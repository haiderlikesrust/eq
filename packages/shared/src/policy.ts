/**
 * The protocol's rules, in one place. The backend (indexer, keeper) and the UI (estimates, explainers) both read
 * from here, so what the site says is what the keeper does.
 *
 * Every coin is a Meteora Dynamic Bonding Curve pool that charges a flat 3% on the quote side of every buy and
 * sell (and keeps charging 3% on its DAMM v2 pool after it graduates). Meteora keeps its protocol share; the rest
 * is claimed by ONE treasury wallet, the fee claimer of every pool, and split per coin:
 *
 *   50%  Equalizer  -> buys the coin back and burns it while the coin's profit pot is above zero
 *   50%  Insurance  -> refunds traders' realized losses on the coin, 100%
 *
 * Everything is accounted in the coin's own quote token (SOL, USDC, an xStock...), so no conversions are needed.
 */

// ---------------------------------------------------------------- curve

/** USD market cap every coin starts at, and where its curve completes and migrates to DAMM v2. */
export const START_MCAP_USD = 2_500;
export const GRADUATION_MCAP_USD = 30_000;
/** Fixed supply of every coin, 6 decimals. */
export const SUPPLY = 1_000_000_000;
export const COIN_DECIMALS = 6;
/** A quote's DBC config is rebuilt when its USD price drifts this far from the price the config was priced at. */
export const CONFIG_DRIFT_BPS = 1_500;

// ---------------------------------------------------------------- fees

/** 3% on every buy and sell, quote side. */
export const TAX_BPS = 300;
/** Meteora's protocol share of every trading fee, on DBC and on DAMM v2. */
export const METEORA_PROTOCOL_SHARE_BPS = 2_000;
/** Share of Meteora's protocol fee rebated to the referral account; swaps built by the site name the treasury. */
export const METEORA_REFERRAL_SHARE_BPS = 2_000;
/** Share of the 3% that reaches the treasury: 80%, or 84% when the swap carried the treasury's referral account. */
export const treasuryShareBps = (withReferral = false) =>
  10_000 - METEORA_PROTOCOL_SHARE_BPS + (withReferral ? (METEORA_PROTOCOL_SHARE_BPS * METEORA_REFERRAL_SHARE_BPS) / 10_000 : 0);

export type BucketKey = "equalizer" | "insurance";

export const buckets: { key: BucketKey; bps: number; label: string; blurb: string }[] = [
  {
    key: "equalizer",
    bps: 5_000,
    label: "Equalizer",
    blurb: "Every profit a trader takes out is added to the coin's pot. This half buys the coin back and burns it until the pot is zero.",
  },
  {
    key: "insurance",
    bps: 5_000,
    label: "Insurance",
    blurb: "Every realized loss is refunded 100%. If the pool is short, you get half of it now and the rest as soon as it refills.",
  },
];

/** Split claimed fees in half; the odd unit goes to insurance so nothing is lost to rounding. */
export function splitFees(amount: bigint): Record<BucketKey, bigint> {
  const equalizer = amount / 2n;
  return { equalizer, insurance: amount - equalizer };
}

/** The keeper claims a coin's fees once at least this much (USD) has accrued, to keep transaction costs sane. */
export const CLAIM_MIN_USD = 1;

// ---------------------------------------------------------------- equalizer (profit pot -> buyback & burn)

export const equalizerPolicy = {
  /** How often the keeper looks for coins to buy back. */
  tickSeconds: 15,
  /** A single buyback spends at most this much (USD), so it keeps buying in steady chunks instead of one spike. */
  maxChunkUsd: 250,
  /** Buybacks smaller than this wait for more fees. */
  minChunkUsd: 0.1,
  /** Slippage tolerated on buybacks. */
  slippageBps: 500,
  /**
   * When the pot is empty the reserve is held for the next profit taken, not burned. There is no cap on the pot:
   * it keeps growing with every profitable sale, and the Equalizer keeps buying for as long as there are fees.
   */
  burnWhenPotEmpty: false,
} as const;

/** The pot still to equalize: profit taken out by traders minus what the Equalizer has already spent. */
export const potOf = (profitTaken: bigint, spent: bigint) => (profitTaken > spent ? profitTaken - spent : 0n);

/** What one buyback spends, in quote raw units. */
export function equalizerSpend(p: { reserve: bigint; pot: bigint; maxChunk: bigint; minChunk: bigint }): bigint {
  const target = equalizerPolicy.burnWhenPotEmpty ? p.reserve : p.pot < p.reserve ? p.pot : p.reserve;
  const spend = target < p.maxChunk ? target : p.maxChunk;
  return spend >= p.minChunk && spend > 0n ? spend : 0n;
}

// ---------------------------------------------------------------- insurance (loss refunds)

export const insurancePolicy = {
  /** How often the keeper pays out. */
  tickSeconds: 20,
  /** A loss is refunded in full: 100%, no cap. */
  coverageBps: 10_000,
  /** When the pool can't cover what a wallet is owed, it pays this share of what the pool holds right now... */
  partialShareBps: 5_000,
  /** ...and the rest stays queued; a queued claim gets at most one partial payment per this many seconds. */
  partialCooldownSeconds: 300,
  /** Refunds are pushed once at least this much (USD) can be paid, so dust doesn't burn gas. */
  minPayoutUsd: 1,
  /** Optional anti-farming knobs. Off by default: every realized loss counts. */
  minHoldSeconds: 0,
  excludeCreator: false,
} as const;

export type PayoutPlan = { amount: bigint; full: boolean; remaining: bigint };

/**
 * What a claim receives from a pool that holds `pool`:
 *  - the pool covers it: paid in full;
 *  - the pool is short: half of the pool now, the rest queued (lost 500, pool 300 -> 150 now, 350 queued).
 */
export function insurancePayout(owed: bigint, pool: bigint, minPayout: bigint): PayoutPlan | null {
  if (owed <= 0n || pool <= 0n) return null;
  // a claim the pool covers is closed in full, however small, so nothing lingers in the queue
  if (pool >= owed) return { amount: owed, full: true, remaining: 0n };
  const amount = (pool * BigInt(insurancePolicy.partialShareBps)) / 10_000n;
  if (amount < minPayout || amount <= 0n) return null;
  return { amount, full: false, remaining: owed - amount };
}

// ---------------------------------------------------------------- PnL (average cost)

/**
 * A wallet's position in one coin, in raw units: coins held, the quote they cost (fees included), and the net PnL
 * realized on sells so far. Losses and profits are netted per wallet and coin, so a wallet that took profit and then
 * lost some of it back is only "owed" its net loss, and only adds its net profit to the pot.
 */
export type Position = { tokens: bigint; cost: bigint; realized: bigint };

export const emptyPosition = (): Position => ({ tokens: 0n, cost: 0n, realized: 0n });

/** A buy: `tokens` received for `quoteGross` paid (fee included). */
export function applyBuy(p: Position, tokens: bigint, quoteGross: bigint): Position {
  return { tokens: p.tokens + tokens, cost: p.cost + quoteGross, realized: p.realized };
}

/**
 * A sell of `tokens` for `quoteNet` received (after fee). Coins beyond what the ledger saw this wallet buy (received
 * by transfer) carry zero cost, so they can only ever count as profit, never as an insurable loss.
 */
export function applySell(p: Position, tokens: bigint, quoteNet: bigint): { next: Position; pnl: bigint } {
  const covered = tokens < p.tokens ? tokens : p.tokens;
  const costOfSold = p.tokens > 0n ? (p.cost * covered) / p.tokens : 0n;
  const pnl = quoteNet - costOfSold;
  return {
    next: { tokens: p.tokens - covered, cost: p.cost - costOfSold, realized: p.realized + pnl },
    pnl,
  };
}

/** Net profit a position adds to the pot, and net loss insurance owes it. */
export const profitOf = (realized: bigint) => (realized > 0n ? realized : 0n);
export const lossOf = (realized: bigint) => (realized < 0n ? -realized : 0n);
