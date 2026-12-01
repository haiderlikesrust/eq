import { randomBytes } from "node:crypto";
import {
  COIN_DECIMALS,
  MONTRA_FEE_BPS,
  TAX_BPS,
  quoteCatalog,
  type Balances,
  type LaunchRequest,
  type LaunchResponse,
  type SwapQuote,
  type SwapRequest,
  type SwapResponse,
  type SwapSide,
} from "@eq/shared";
import { all, big, one, run, tx, type CoinRow } from "../db";
import { collected, curveBuy, curveSell, priceOf, seedFor, SUPPLY_RAW, toRaw, toUi } from "../curve";
import { UserError, now, type Engine, type Job } from "../engine";
import { getCoin, markGraduated, recordLaunch, recordTrade, setSystemWallets } from "../ledger";
import { openingOf, quoteRow } from "../prices";

export const randomAddress = () => `0x${randomBytes(20).toString("hex")}`;
const fakeHash = () => `0x${randomBytes(32).toString("hex")}`;

/** The demo treasury: one wallet for every pool's fees, buybacks and refunds, like on-chain. */
export const DEMO_TREASURY = `0x${"e0a112e".padEnd(39, "0")}1`;
/** What a new demo wallet starts with: HYPE plus this much USD of every other pair. */
const FAUCET_HYPE = 100;
const FAUCET_USD = 5_000;

type Fill = {
  quote: SwapQuote;
  /** Gross quote of the fill (paid incl. fee on buys, before fee on sells), raw. */
  grossQuote: bigint;
  tokens: bigint;
  fee: bigint;
  next: { sqrtPrice: number; price: number; quoteReserve: bigint };
};

/**
 * The demo chain: the same launches, swaps, fee claims, buybacks and refunds, applied to SQLite with the math a
 * Montra pool uses. Balances live in the `balance` table. Nothing touches a network.
 */
export class DemoEngine implements Engine {
  readonly demo = true;
  readonly treasury = DEMO_TREASURY;

  async start() {
    setSystemWallets([this.treasury]);
  }

  jobs(): Job[] {
    return [];
  }

  // ---------------------------------------------------------------- balances

  private bal(wallet: string, mint: string) {
    return big(one<{ amount: string }>("SELECT amount FROM balance WHERE wallet = ? AND mint = ?", wallet, mint)?.amount);
  }

  move(wallet: string, mint: string, delta: bigint) {
    const next = this.bal(wallet, mint) + delta;
    if (next < 0n) throw new UserError("Not enough balance.");
    run("INSERT INTO balance (wallet, mint, amount) VALUES (?, ?, ?) ON CONFLICT(wallet, mint) DO UPDATE SET amount = excluded.amount", wallet, mint, next);
  }

  /** New demo wallets get HYPE and some of every other pair, once. */
  fund(wallet: string) {
    if (one("SELECT 1 FROM balance WHERE wallet = ? AND mint = ?", wallet, "funded")) return;
    tx(() => {
      run("INSERT INTO balance (wallet, mint, amount) VALUES (?, 'funded', '1')", wallet);
      for (const q of all<{ mint: string; decimals: number; usd: number; native: number }>("SELECT mint, decimals, usd, native FROM quote WHERE available = 1")) {
        const ui = q.native ? FAUCET_HYPE : q.usd > 0 ? FAUCET_USD / q.usd : 0;
        if (ui > 0) this.move(wallet, q.mint, toRaw(ui, q.decimals));
      }
    });
  }

  async balances(owner: string): Promise<Balances> {
    if (owner !== this.treasury) this.fund(owner);
    const rows = all<{ mint: string; amount: string; native: number | null }>(
      "SELECT b.mint, b.amount, q.native FROM balance b LEFT JOIN quote q ON q.mint = b.mint WHERE b.wallet = ? AND b.mint != 'funded'",
      owner,
    );
    const tokens: Record<string, string> = {};
    let native = "0";
    for (const r of rows) {
      if (r.native) native = r.amount;
      else if (r.amount !== "0") tokens[r.mint] = r.amount;
    }
    return { native, tokens };
  }

  // ---------------------------------------------------------------- launch

  async launch(req: LaunchRequest, metadataUri: (mint: string) => Promise<string>): Promise<LaunchResponse> {
    if (req.wallet !== this.treasury) this.fund(req.wallet);
    const mint = randomAddress();
    const uri = await metadataUri(mint);
    const initial = big(req.initialBuy);
    if (initial > 0n && this.bal(req.wallet, req.quote) < initial) throw new UserError("Not enough balance for the first buy.");
    this.createCoin({ ...req, uri, mint }, now());
    if (initial > 0n) this.applySwap(getCoin(mint)!, req.wallet, "buy", initial, 10_000, now());
    return { calls: [], demo: true, mint, hash: fakeHash() };
  }

  /** Inserts a coin on its pair's launch row, as Montra's factory would (also used by the market simulator). */
  createCoin(l: LaunchRequest & { uri: string; mint: string }, ts: number) {
    const q = quoteRow(l.quote);
    if (!q || !q.available) throw new UserError("That pair isn't available.");
    const seed = seedFor(openingOf(q), q.grad_ticks);
    recordLaunch({
      mint: l.mint,
      pool: fakeHash(),
      config: String(q.config_id),
      quote: l.quote,
      name: l.name,
      symbol: l.symbol,
      image: l.image,
      description: l.description,
      website: l.website ?? "",
      twitter: l.twitter ?? "",
      telegram: l.telegram ?? "",
      uri: l.uri,
      creator: l.wallet,
      createdAt: ts,
      sqrtStart: seed.sqrtStart,
      sqrtGrad: seed.sqrtGrad,
      liquidity: seed.liquidity,
      threshold: toRaw(seed.threshold, q.decimals),
      supply: SUPPLY_RAW,
    });
  }

  // ---------------------------------------------------------------- swaps

  /** Quotes a swap in the coin's pool: 3% off the quote side, then the seed's line. */
  fill(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Fill {
    const qDec = quoteRow(c.quote)?.decimals ?? 18;
    const state = { sqrtPrice: c.sqrt_price, liquidity: c.liquidity, sqrtStart: c.sqrt_start };
    const before = priceOf(c.sqrt_price);
    let out: number;
    let fee: number;
    let gross: number;
    let nextSqrt: number;
    if (side === "buy") {
      gross = toUi(amount, qDec);
      if (gross <= 0) throw new UserError("Enter an amount.");
      fee = (gross * TAX_BPS) / 10_000;
      const r = curveBuy(state, gross - fee);
      out = r.out;
      nextSqrt = r.next;
    } else {
      const coins = toUi(amount, COIN_DECIMALS);
      if (coins <= 0) throw new UserError("Enter an amount.");
      const r = curveSell(state, coins);
      gross = r.out;
      fee = (gross * TAX_BPS) / 10_000;
      out = gross - fee;
      nextSqrt = r.next;
    }
    const outRaw = toRaw(out, side === "buy" ? COIN_DECIMALS : qDec);
    const feeRaw = toRaw(fee, qDec);
    const price = priceOf(nextSqrt);
    return {
      quote: {
        side,
        amountIn: amount.toString(),
        amountOut: outRaw.toString(),
        minOut: ((outRaw * BigInt(10_000 - Math.min(slippageBps, 10_000))) / 10_000n).toString(),
        fee: feeRaw.toString(),
        feeBps: TAX_BPS,
        priceImpact: before > 0 ? Math.abs(price - before) / before : 0,
      },
      grossQuote: side === "buy" ? amount : toRaw(gross, qDec),
      tokens: side === "buy" ? outRaw : amount,
      fee: feeRaw,
      next: { sqrtPrice: nextSqrt, price, quoteReserve: toRaw(collected({ ...state, sqrtPrice: nextSqrt }), qDec) },
    };
  }

  /** Applies a swap: balances, pool state and the ledger. Returns the fill. */
  applySwap(coin: CoinRow, wallet: string, side: SwapSide, amount: bigint, slippageBps: number, ts: number) {
    return tx(() => {
      // re-read inside the transaction: during an update the other server may have just traded this pool
      const c = getCoin(coin.mint) ?? coin;
      const f = this.fill(c, side, amount, slippageBps);
      if (f.tokens <= 0n || f.grossQuote <= 0n) throw new UserError("That amount is too small to trade.");
      if (side === "buy") {
        this.move(wallet, c.quote, -f.grossQuote);
        // the treasury never holds what it buys back: those coins are burned in the same step
        if (wallet !== this.treasury) this.move(wallet, c.mint, f.tokens);
      } else {
        this.move(wallet, c.mint, -f.tokens);
        this.move(wallet, c.quote, f.grossQuote - f.fee);
      }
      // Montra keeps 0.4% of the trade; the rest of the fee is the treasury's to claim
      const montra = (f.grossQuote * BigInt(MONTRA_FEE_BPS)) / 10_000n;
      recordTrade({
        id: `${fakeHash()}:0`,
        coin: c.mint,
        wallet,
        isBuy: side === "buy",
        quoteAmount: f.grossQuote,
        tokenAmount: f.tokens,
        fee: f.fee,
        claimable: f.fee > montra ? f.fee - montra : 0n,
        price: f.next.price,
        sqrtPrice: f.next.sqrtPrice,
        quoteReserve: f.next.quoteReserve,
        ts,
        tx: fakeHash(),
      });
      if (!c.graduated && f.next.sqrtPrice >= c.sqrt_mig) markGraduated(c.mint, ts);
      return f;
    });
  }

  async swapQuote(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Promise<SwapQuote> {
    return this.fill(c, side, amount, slippageBps).quote;
  }

  async swap(c: CoinRow, req: SwapRequest): Promise<SwapResponse> {
    this.fund(req.wallet);
    const amount = big(req.amount);
    const have = this.bal(req.wallet, req.side === "buy" ? c.quote : c.mint);
    if (have < amount) throw new UserError("Not enough balance.");
    const f = this.applySwap(c, req.wallet, req.side, amount, req.slippageBps, now());
    return { calls: [], demo: true, quote: f.quote, hash: fakeHash() };
  }

  async ingest() {}

  // ---------------------------------------------------------------- treasury

  async claimFees(c: CoinRow) {
    const amount = big(c.fees_pending);
    if (amount > 0n) this.move(this.treasury, c.quote, amount);
    return { amount, tx: fakeHash() };
  }

  async buyAndBurn(c: CoinRow, spend: bigint, slippageBps: number) {
    const have = this.bal(this.treasury, c.quote);
    const amount = spend < have ? spend : have;
    if (amount <= 0n) return { spent: 0n, tokens: 0n, tx: "" };
    const f = this.applySwap(c, this.treasury, "buy", amount, slippageBps, now());
    return { spent: f.grossQuote, tokens: f.tokens, tx: fakeHash() };
  }

  async payout(c: CoinRow, items: { wallet: string; amount: bigint }[]) {
    const out: { wallet: string; amount: bigint; tx: string }[] = [];
    for (const it of items) {
      if (this.bal(this.treasury, c.quote) < it.amount) break;
      this.move(this.treasury, c.quote, -it.amount);
      this.move(it.wallet, c.quote, it.amount);
      // on Elysium every refund is its own transaction
      out.push({ ...it, tx: fakeHash() });
    }
    return out;
  }
}

/** The pairs the demo market seeds coins on: mostly HYPE, some of the others. */
export const demoQuotes = () => {
  const bySymbol = new Map(quoteCatalog.map((q) => [q.symbol, q.address]));
  return ["HYPE", "HYPE", "HYPE", "HYPE", "HYPE", "KNTQ", "wNVDAx", "HYPE", "wSPYx", "EQTSLA", "MONTRA", "xyz:NVDA3L", "HYPE", "wQQQx"].map((s) => bySymbol.get(s)!).filter(Boolean);
};
