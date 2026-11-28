import {
  applyBuy,
  applySell,
  insurancePolicy,
  lossOf,
  potOf,
  profitOf,
  splitFees,
  type Notification,
  type Position,
} from "@eq/shared";
import { all, big, one, run, tx, type ClaimRow, type CoinRow, type PositionRow } from "./db";
import { quoteRow, quoteUsd } from "./prices";
import { toUi } from "./curve";

/**
 * The ledger: every launch, trade, fee claim, buyback and refund goes through here. It keeps each wallet's average
 * cost position per coin, and from it the two numbers the protocol runs on:
 *  - the coin's profit pot (net profit traders took out, minus what the Equalizer already spent), and
 *  - each wallet's insurance claim (net realized loss on the coin, minus what it was refunded).
 */

/** Wallets the ledger never treats as traders: the treasury (buybacks) and pool vaults. */
export const SYSTEM = new Set<string>();
export const setSystemWallets = (wallets: string[]) => wallets.forEach((w) => SYSTEM.add(w));

export const getCoin = (mint: string) => one<CoinRow>("SELECT * FROM coin WHERE mint = ?", mint);
export const coinByPool = (pool: string) => one<CoinRow>("SELECT * FROM coin WHERE pool = ? OR damm_pool = ?", pool, pool);

export type LaunchRecord = {
  mint: string;
  pool: string;
  config: string;
  quote: string;
  name: string;
  symbol: string;
  image: string;
  description: string;
  website: string;
  twitter: string;
  telegram: string;
  uri: string;
  creator: string;
  createdAt: number;
  sqrtStart: number;
  sqrtMig: number;
  liquidity: number;
  threshold: bigint;
  supply: bigint;
};

export function recordLaunch(l: LaunchRecord) {
  if (getCoin(l.mint)) return;
  run(
    `INSERT INTO coin (mint, pool, config, quote, name, symbol, image, description, website, twitter, telegram, uri, creator, created_at,
       supply, sqrt_start, sqrt_mig, liquidity, sqrt_price, threshold, price)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    l.mint,
    l.pool,
    l.config,
    l.quote,
    l.name.slice(0, 32),
    l.symbol.slice(0, 10),
    l.image,
    l.description.slice(0, 600),
    l.website,
    l.twitter,
    l.telegram,
    l.uri,
    l.creator,
    l.createdAt,
    l.supply,
    l.sqrtStart,
    l.sqrtMig,
    l.liquidity,
    l.sqrtStart,
    l.threshold,
    l.sqrtStart * l.sqrtStart,
  );
}

export type TradeRecord = {
  id: string;
  coin: string;
  wallet: string;
  isBuy: boolean;
  /** Gross quote: paid (fee included) on a buy, before the fee on a sell. Raw. */
  quoteAmount: bigint;
  tokenAmount: bigint;
  /** The whole 3% fee, raw quote. */
  fee: bigint;
  /** The treasury's share of the fee (after Meteora's protocol share), raw quote. */
  claimable: bigint;
  /** Pool price after the trade, quote per coin, whole units. */
  price: number;
  sqrtPrice?: number;
  quoteReserve?: bigint;
  damm?: { base: number; quote: number };
  ts: number;
  tx: string;
};

const readPosition = (coin: string, wallet: string) => one<PositionRow>("SELECT * FROM position WHERE coin = ? AND wallet = ?", coin, wallet);

export function recordTrade(t: TradeRecord): boolean {
  return tx(() => {
    if (one("SELECT 1 FROM trade WHERE id = ?", t.id)) return false;
    const c = getCoin(t.coin);
    if (!c) return false;
    const q = quoteRow(c.quote);
    const qDec = q?.decimals ?? 9;
    const usdPerQuote = q?.usd ?? 0;
    const kind = SYSTEM.has(t.wallet) ? "buyback" : "trade";
    const quoteUi = toUi(t.quoteAmount, qDec);
    const usd = quoteUi * usdPerQuote;

    run(
      `UPDATE coin SET price = ?, sqrt_price = COALESCE(?, sqrt_price), quote_reserve = COALESCE(?, quote_reserve),
         damm_base = COALESCE(?, damm_base), damm_quote = COALESCE(?, damm_quote),
         volume_usd = volume_usd + ?, trades = trades + 1, last_trade_at = MAX(COALESCE(last_trade_at, 0), ?),
         fees_pending = ? WHERE mint = ?`,
      t.price,
      t.sqrtPrice ?? null,
      t.quoteReserve !== undefined ? t.quoteReserve.toString() : null,
      t.damm?.base ?? null,
      t.damm?.quote ?? null,
      usd,
      t.ts,
      (big(c.fees_pending) + t.claimable).toString(),
      c.mint,
    );

    let pnl: bigint | null = null;
    if (kind === "trade") pnl = applyToPosition(c, t);

    run(
      `INSERT INTO trade (id, coin, wallet, side, kind, quote_amount, token_amount, fee, price, price_usd, usd, pnl, pnl_usd, ts, tx)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      t.id,
      c.mint,
      t.wallet,
      t.isBuy ? "buy" : "sell",
      kind,
      t.quoteAmount,
      t.tokenAmount,
      t.fee,
      t.price,
      t.price * usdPerQuote,
      usd,
      pnl,
      pnl === null ? null : toUi(pnl, qDec) * usdPerQuote,
      t.ts,
      t.tx,
    );
    return true;
  });
}

/** Moves the wallet's position, then the coin's pot and the wallet's claim by what changed. Returns the sell's PnL. */
function applyToPosition(c: CoinRow, t: TradeRecord): bigint | null {
  const row = readPosition(c.mint, t.wallet);
  const prev: Position = { tokens: big(row?.tokens), cost: big(row?.cost), realized: big(row?.realized) };
  const prevInsured = big(row?.insured);
  let next: Position;
  let pnl: bigint | null = null;
  let insured = prevInsured;
  let openedAt = row?.first_at ?? t.ts;
  if (t.isBuy) {
    if (prev.tokens === 0n) openedAt = t.ts;
    next = applyBuy(prev, t.tokenAmount, t.quoteAmount);
  } else {
    const r = applySell(prev, t.tokenAmount, t.quoteAmount - t.fee);
    next = r.next;
    pnl = r.pnl;
    // optional anti-farming: losses on very short holds, or the creator's own, aren't insured
    const held = t.ts - openedAt;
    const excluded = (insurancePolicy.excludeCreator && t.wallet === c.creator) || (pnl < 0n && held < insurancePolicy.minHoldSeconds);
    if (!excluded) insured += pnl;
  }
  run(
    `INSERT INTO position (coin, wallet, tokens, cost, realized, insured, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(coin, wallet) DO UPDATE SET tokens = excluded.tokens, cost = excluded.cost, realized = excluded.realized,
       insured = excluded.insured, first_at = excluded.first_at, last_at = excluded.last_at`,
    c.mint,
    t.wallet,
    next.tokens,
    next.cost,
    next.realized,
    insured,
    openedAt,
    t.ts,
  );
  if (pnl === null) return null;

  // the pot grows (or shrinks back) with the wallet's net profit on the coin
  const dProfit = profitOf(next.realized) - profitOf(prev.realized);
  if (dProfit !== 0n) {
    const fresh = getCoin(c.mint)!;
    const profit = big(fresh.eq_profit) + dProfit;
    run("UPDATE coin SET eq_profit = ? WHERE mint = ?", profit > 0n ? profit : 0n, c.mint);
  }

  // the claim follows the wallet's net insured loss on the coin
  const loss = lossOf(insured);
  const claim = one<ClaimRow>("SELECT * FROM claim WHERE coin = ? AND wallet = ?", c.mint, t.wallet);
  if (!claim && loss === 0n) return pnl;
  const paid = big(claim?.paid);
  const owedBefore = claim ? big(claim.loss) - paid : 0n;
  const owedAfter = loss - paid;
  let queuedAt = claim?.queued_at ?? null;
  if (owedAfter > 0n && (owedBefore <= 0n || queuedAt === null)) queuedAt = t.ts;
  if (owedAfter <= 0n) queuedAt = null;
  run(
    `INSERT INTO claim (coin, wallet, loss, paid, queued_at, last_paid_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(coin, wallet) DO UPDATE SET loss = excluded.loss, queued_at = excluded.queued_at`,
    c.mint,
    t.wallet,
    loss,
    paid,
    queuedAt,
    claim?.last_paid_at ?? null,
  );
  if (owedAfter > owedBefore && owedAfter > 0n) {
    const q = quoteRow(c.quote);
    const ui = toUi(owedAfter, q?.decimals ?? 9);
    notify(t.wallet, c.mint, "claim_queued", `Loss on $${c.symbol} insured`, `${fmt(ui)} ${q?.symbol ?? ""} is owed to you. Refunds are sent to your wallet automatically from the coin's insurance pool.`, t.ts);
  }
  return pnl;
}

// ---------------------------------------------------------------- treasury moves

/** Fees the treasury claimed for a coin: half to its Equalizer reserve, half to its insurance pool. */
export function recordFeeClaim(mint: string, amount: bigint, ts: number, txSig: string) {
  if (amount <= 0n) return;
  tx(() => {
    const c = getCoin(mint)!;
    const { equalizer, insurance } = splitFees(amount);
    const pending = big(c.fees_pending) - amount;
    run(
      `UPDATE coin SET fees_pending = ?, fees_claimed = ?, eq_reserve = ?, ins_pool = ?, ins_in = ? WHERE mint = ?`,
      pending > 0n ? pending : 0n,
      big(c.fees_claimed) + amount,
      big(c.eq_reserve) + equalizer,
      big(c.ins_pool) + insurance,
      big(c.ins_in) + insurance,
      mint,
    );
    run("INSERT INTO fee_claim (coin, amount, to_eq, to_ins, ts, tx) VALUES (?, ?, ?, ?, ?, ?)", mint, amount, equalizer, insurance, ts, txSig);
  });
}

/** A buyback: `spent` quote from the coin's reserve bought `tokens`, which were burned. */
export function recordBurn(mint: string, spent: bigint, tokens: bigint, ts: number, txSig: string) {
  tx(() => {
    const c = getCoin(mint)!;
    const potBefore = potOf(big(c.eq_profit), big(c.eq_spent));
    const reserve = big(c.eq_reserve) - spent;
    run(
      `UPDATE coin SET eq_reserve = ?, eq_spent = ?, eq_burned = ?, burned = ?, eq_count = eq_count + 1, eq_last_at = ? WHERE mint = ?`,
      reserve > 0n ? reserve : 0n,
      big(c.eq_spent) + spent,
      big(c.eq_burned) + tokens,
      big(c.burned) + tokens,
      ts,
      mint,
    );
    run("INSERT INTO burn (coin, spent, tokens, pot_before, ts, tx) VALUES (?, ?, ?, ?, ?, ?)", mint, spent, tokens, potBefore, ts, txSig);
  });
}

/** A refund sent to a wallet from the coin's insurance pool. */
export function recordPayout(mint: string, wallet: string, amount: bigint, ts: number, txSig: string) {
  tx(() => {
    const c = getCoin(mint)!;
    const claim = one<ClaimRow>("SELECT * FROM claim WHERE coin = ? AND wallet = ?", mint, wallet)!;
    const paid = big(claim.paid) + amount;
    const remaining = big(claim.loss) - paid;
    const full = remaining <= 0n;
    const pool = big(c.ins_pool) - amount;
    run("UPDATE coin SET ins_pool = ?, ins_paid = ?, ins_count = ins_count + 1 WHERE mint = ?", pool > 0n ? pool : 0n, big(c.ins_paid) + amount, mint);
    run("UPDATE claim SET paid = ?, last_paid_at = ?, queued_at = ? WHERE coin = ? AND wallet = ?", paid, ts, full ? null : claim.queued_at, mint, wallet);
    run(
      "INSERT INTO payout (coin, wallet, amount, remaining, full, ts, tx) VALUES (?, ?, ?, ?, ?, ?, ?)",
      mint,
      wallet,
      amount,
      remaining > 0n ? remaining : 0n,
      full,
      ts,
      txSig,
    );
    const q = quoteRow(c.quote);
    const dec = q?.decimals ?? 9;
    const sym = q?.symbol ?? "";
    if (full) {
      notify(wallet, mint, "refund_full", `Refunded in full on $${c.symbol}`, `${fmt(toUi(amount, dec))} ${sym} was sent to your wallet. Your loss on $${c.symbol} is now fully covered.`, ts);
    } else {
      notify(
        wallet,
        mint,
        "refund_partial",
        `Partial refund on $${c.symbol}`,
        `${fmt(toUi(amount, dec))} ${sym} was sent to your wallet. The pool was short, so ${fmt(toUi(remaining, dec))} ${sym} is still queued — it's sent automatically as soon as the pool refills.`,
        ts,
      );
    }
  });
}

// ---------------------------------------------------------------- notifications

export function notify(wallet: string, coin: string, kind: Notification["kind"], title: string, body: string, ts: number) {
  if (SYSTEM.has(wallet)) return;
  run("INSERT INTO notification (wallet, coin, kind, title, body, ts) VALUES (?, ?, ?, ?, ?, ?)", wallet, coin, kind, title, body, ts);
}

const fmt = (n: number) =>
  n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n >= 1 ? n.toFixed(2) : n >= 0.01 ? n.toFixed(4) : n.toPrecision(3);

// ---------------------------------------------------------------- derived numbers

export const potRaw = (c: CoinRow) => potOf(big(c.eq_profit), big(c.eq_spent));
export const owedRaw = (mint: string) =>
  all<{ loss: string; paid: string }>("SELECT loss, paid FROM claim WHERE coin = ? AND queued_at IS NOT NULL", mint).reduce((s, r) => {
    const o = big(r.loss) - big(r.paid);
    return o > 0n ? s + o : s;
  }, 0n);

/** Claims waiting on a coin, oldest first: the order refunds are paid in. */
export const claimQueue = (mint: string) =>
  all<ClaimRow>("SELECT * FROM claim WHERE coin = ? AND queued_at IS NOT NULL ORDER BY queued_at ASC, wallet ASC", mint).filter(
    (r) => big(r.loss) > big(r.paid),
  );

export const usdOf = (raw: bigint | string, quote: string) => {
  const q = quoteRow(quote);
  return toUi(typeof raw === "string" ? big(raw) : raw, q?.decimals ?? 9) * (q?.usd ?? quoteUsd(quote));
};
