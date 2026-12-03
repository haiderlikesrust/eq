import { randomBytes } from "node:crypto";
import bs58 from "bs58";
import {
  COIN_DECIMALS,
  GRADUATION_MCAP_USD,
  NATIVE_MINT,
  START_MCAP_USD,
  TAX_BPS,
  quoteCatalog,
  treasuryShareBps,
  type Balances,
  type LaunchRequest,
  type LaunchResponse,
  type PairSetup,
  type SwapQuote,
  type SwapRequest,
  type SwapResponse,
  type SwapSide,
} from "@eq/shared";
import { all, big, one, run, tx, type CoinRow } from "../db";
import { cpBuy, cpSell, curveBuy, curveSell, priceOf, SUPPLY_RAW, toRaw, toUi } from "../curve";
import { UserError, now, type Engine, type Job } from "../engine";
import { getCoin, recordLaunch, recordTrade, setSystemWallets } from "../ledger";
import { activeConfig, configCurve, currentTargets, quoteRow } from "../prices";

export const randomAddress = () => bs58.encode(randomBytes(32));
const fakeSig = () => bs58.encode(randomBytes(64));

/** The demo treasury: one wallet for every pool's fees, buybacks and refunds, like on-chain. */
export const DEMO_TREASURY = "EQua1izeTreasuryWa11et1111111111111111111111";
/** What a new demo wallet starts with: SOL plus this much USD of every quote asset. */
const FAUCET_SOL = 50;
const FAUCET_USD = 5_000;

type Fill = {
  quote: SwapQuote;
  /** Gross quote of the fill (paid incl. fee on buys, before fee on sells), raw. */
  grossQuote: bigint;
  tokens: bigint;
  fee: bigint;
  next: { sqrtPrice: number; price: number; quoteReserve: bigint; dammBase: number; dammQuote: number; completes: boolean };
};

/**
 * The demo chain: the same launches, swaps, fee claims, buybacks and refunds, applied to SQLite with the curve math
 * Meteora uses. Balances live in the `balance` table. Nothing touches a network.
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

  /** New demo wallets get SOL and some of every quote asset, once. */
  fund(wallet: string) {
    if (one("SELECT 1 FROM balance WHERE wallet = ? AND mint = ?", wallet, "funded")) return;
    tx(() => {
      run("INSERT INTO balance (wallet, mint, amount) VALUES (?, 'funded', '1')", wallet);
      for (const q of all<{ mint: string; decimals: number; usd: number }>("SELECT mint, decimals, usd FROM quote WHERE available = 1")) {
        const ui = q.mint === NATIVE_MINT ? FAUCET_SOL : q.usd > 0 ? FAUCET_USD / q.usd : 0;
        if (ui > 0) this.move(wallet, q.mint, toRaw(ui, q.decimals));
      }
    });
  }

  async balances(owner: string): Promise<Balances> {
    if (owner !== this.treasury) this.fund(owner);
    const rows = all<{ mint: string; amount: string }>("SELECT mint, amount FROM balance WHERE wallet = ? AND mint != 'funded'", owner);
    const tokens: Record<string, string> = {};
    let sol = "0";
    for (const r of rows) {
      if (r.mint === NATIVE_MINT) sol = r.amount;
      else if (r.amount !== "0") tokens[r.mint] = r.amount;
    }
    return { sol, tokens };
  }

  // ---------------------------------------------------------------- configs and pairs

  async ensureConfig(quote: string) {
    const q = quoteRow(quote);
    if (!q || !q.available) throw new UserError("That quote asset isn't available.");
    const cfg = activeConfig(quote);
    if (cfg && currentTargets(cfg) && Math.abs(q.usd - cfg.quote_usd) / cfg.quote_usd < 0.15) return cfg;
    const curve = configCurve({ quote_usd: q.usd, start_mcap: START_MCAP_USD, grad_mcap: GRADUATION_MCAP_USD });
    const address = randomAddress();
    run("UPDATE config SET active = 0 WHERE quote = ?", quote);
    run(
      "INSERT INTO config (address, quote, quote_usd, threshold, start_mcap, grad_mcap, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      address,
      quote,
      q.usd,
      toRaw(curve.threshold, q.decimals),
      START_MCAP_USD,
      GRADUATION_MCAP_USD,
      now(),
    );
    return activeConfig(quote)!;
  }

  async checkQuoteMint(mint: string) {
    // the demo has no chain to read; any address works as a custom pair priced at $1
    return { decimals: 6, symbol: `T${mint.slice(0, 4).toUpperCase()}`, name: "Custom token" };
  }

  async pairSetup(_wallet: string, quote: string): Promise<PairSetup> {
    const cfg = await this.ensureConfig(quote);
    return { tx: null, demo: true, config: cfg.address, rentLamports: "0" };
  }

  // ---------------------------------------------------------------- launch

  async launch(req: LaunchRequest, metadataUri: (mint: string) => Promise<string>): Promise<LaunchResponse> {
    if (req.wallet !== this.treasury) this.fund(req.wallet);
    const cfg = await this.ensureConfig(req.quote);
    const mint = randomAddress();
    const pool = randomAddress();
    const uri = await metadataUri(mint);
    const initial = big(req.initialBuy);
    if (initial > 0n && this.bal(req.wallet, req.quote) < initial) throw new UserError("Not enough balance for the first buy.");
    this.createCoin({ ...req, uri, mint, pool, config: cfg.address }, now());
    if (initial > 0n) this.applySwap(getCoin(mint)!, req.wallet, "buy", initial, 10_000, true, now());
    return { tx: null, demo: true, mint, pool, signature: fakeSig() };
  }

  /** Inserts a coin on its quote's current config (also used by the market simulator). */
  createCoin(l: LaunchRequest & { uri: string; mint: string; pool: string; config: string }, ts: number) {
    const cfg = one<{ quote_usd: number; start_mcap: number; grad_mcap: number; threshold: string }>("SELECT * FROM config WHERE address = ?", l.config)!;
    const curve = configCurve(cfg);
    recordLaunch({
      mint: l.mint,
      pool: l.pool,
      config: l.config,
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
      sqrtStart: curve.sqrtStart,
      sqrtMig: curve.sqrtMig,
      liquidity: curve.liquidity,
      threshold: big(cfg.threshold),
      supply: SUPPLY_RAW,
    });
  }

  // ---------------------------------------------------------------- swaps

  /** Quotes a swap on the coin's current venue: the curve, or the constant-product pool after graduation. */
  fill(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Fill {
    const qDec = quoteRow(c.quote)?.decimals ?? 9;
    const before = c.price || priceOf(c.sqrt_price);
    const venue = c.graduated ? "damm" : "dbc";
    let out = 0;
    let fee = 0;
    let grossQuote = 0;
    let tokens = 0;
    let next: Fill["next"];
    if (side === "buy") {
      const gross = toUi(amount, qDec);
      if (gross <= 0) throw new UserError("Enter an amount.");
      const feeFull = (gross * TAX_BPS) / 10_000;
      const net = gross - feeFull;
      if (venue === "dbc") {
        const r = curveBuy({ sqrtPrice: c.sqrt_price, liquidity: c.liquidity, sqrtStart: c.sqrt_start, sqrtMig: c.sqrt_mig }, net);
        // the last buy on a curve only uses what it takes to complete it
        const share = net > 0 ? r.used / net : 0;
        grossQuote = gross * share;
        fee = feeFull * share;
        tokens = out = r.out;
        const reserve = c.liquidity * (r.next - c.sqrt_start);
        const completes = r.next >= c.sqrt_mig * 0.999999;
        next = { sqrtPrice: r.next, price: priceOf(r.next), quoteReserve: toRaw(reserve, qDec), dammBase: 0, dammQuote: 0, completes };
      } else {
        const r = cpBuy(c.damm_base, c.damm_quote, net);
        grossQuote = gross;
        fee = feeFull;
        tokens = out = r.out;
        next = { sqrtPrice: Math.sqrt(r.quote / r.base), price: r.quote / r.base, quoteReserve: big(c.quote_reserve), dammBase: r.base, dammQuote: r.quote, completes: false };
      }
    } else {
      const coins = toUi(amount, COIN_DECIMALS);
      if (coins <= 0) throw new UserError("Enter an amount.");
      let gross: number;
      if (venue === "dbc") {
        const r = curveSell({ sqrtPrice: c.sqrt_price, liquidity: c.liquidity, sqrtStart: c.sqrt_start, sqrtMig: c.sqrt_mig }, coins);
        gross = r.out;
        const reserve = c.liquidity * (r.next - c.sqrt_start);
        next = { sqrtPrice: r.next, price: priceOf(r.next), quoteReserve: toRaw(reserve, qDec), dammBase: 0, dammQuote: 0, completes: false };
      } else {
        const r = cpSell(c.damm_base, c.damm_quote, coins);
        gross = r.out;
        next = { sqrtPrice: Math.sqrt(r.quote / r.base), price: r.quote / r.base, quoteReserve: big(c.quote_reserve), dammBase: r.base, dammQuote: r.quote, completes: false };
      }
      fee = (gross * TAX_BPS) / 10_000;
      out = gross - fee;
      grossQuote = gross;
      tokens = coins;
    }
    const outRaw = side === "buy" ? toRaw(out, COIN_DECIMALS) : toRaw(out, qDec);
    const feeRaw = toRaw(fee, qDec);
    const usedIn = side === "buy" ? toRaw(grossQuote, qDec) : amount;
    return {
      quote: {
        side,
        amountIn: usedIn.toString(),
        amountOut: outRaw.toString(),
        minOut: ((outRaw * BigInt(10_000 - Math.min(slippageBps, 10_000))) / 10_000n).toString(),
        fee: feeRaw.toString(),
        feeBps: TAX_BPS,
        priceImpact: before > 0 ? Math.abs(next.price - before) / before : 0,
        venue,
      },
      grossQuote: toRaw(grossQuote, qDec),
      tokens: side === "buy" ? toRaw(tokens, COIN_DECIMALS) : amount,
      fee: feeRaw,
      next,
    };
  }

  /** Applies a swap: balances, pool state and the ledger. Returns the fill. */
  applySwap(coin: CoinRow, wallet: string, side: SwapSide, amount: bigint, slippageBps: number, viaSite: boolean, ts: number) {
    return tx(() => {
      // re-read inside the transaction: during an update the other server may have just traded this pool
      const c = getCoin(coin.mint) ?? coin;
      const f = this.fill(c, side, amount, slippageBps);
      if (side === "buy" && f.tokens <= 0n) throw new UserError("This curve is complete; trading resumes on the graduated pool.");
      if (side === "buy") {
        this.move(wallet, c.quote, -f.grossQuote);
        if (wallet !== this.treasury) this.move(wallet, c.mint, f.tokens);
      } else {
        this.move(wallet, c.mint, -f.tokens);
        this.move(wallet, c.quote, f.grossQuote - f.fee);
      }
      const claimable = (f.fee * BigInt(treasuryShareBps(viaSite))) / 10_000n;
      recordTrade({
        id: `${fakeSig()}:0`,
        coin: c.mint,
        wallet,
        isBuy: side === "buy",
        quoteAmount: f.grossQuote,
        tokenAmount: f.tokens,
        fee: f.fee,
        claimable,
        price: f.next.price,
        sqrtPrice: f.next.sqrtPrice,
        quoteReserve: f.next.quoteReserve,
        damm: c.graduated ? { base: f.next.dammBase, quote: f.next.dammQuote } : undefined,
        ts,
        tx: fakeSig(),
      });
      if (f.next.completes) this.graduate(getCoin(c.mint)!, ts);
      return f;
    });
  }

  /** The curve completed: migrate to the (simulated) DAMM v2 pool at the migration price, like Meteora does. */
  private graduate(c: CoinRow, ts: number) {
    const qDec = quoteRow(c.quote)?.decimals ?? 9;
    const quote = toUi(big(c.quote_reserve), qDec);
    const price = priceOf(c.sqrt_mig);
    run(
      "UPDATE coin SET graduated = 1, graduated_at = ?, damm_pool = ?, damm_quote = ?, damm_base = ?, price = ? WHERE mint = ?",
      ts,
      randomAddress(),
      quote,
      quote / price,
      price,
      c.mint,
    );
  }

  async swapQuote(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Promise<SwapQuote> {
    return this.fill(c, side, amount, slippageBps).quote;
  }

  async swap(c: CoinRow, req: SwapRequest): Promise<SwapResponse> {
    this.fund(req.wallet);
    const amount = big(req.amount);
    const have = this.bal(req.wallet, req.side === "buy" ? c.quote : c.mint);
    if (have < amount) throw new UserError("Not enough balance.");
    const f = this.applySwap(c, req.wallet, req.side, amount, req.slippageBps, true, now());
    return { tx: null, demo: true, quote: f.quote, signature: fakeSig() };
  }

  async ingest() {}

  // ---------------------------------------------------------------- treasury

  async claimFees(c: CoinRow) {
    const amount = big(c.fees_pending);
    if (amount > 0n) this.move(this.treasury, c.quote, amount);
    return { amount, tx: fakeSig() };
  }

  async buyAndBurn(c: CoinRow, spend: bigint, slippageBps: number) {
    const have = this.bal(this.treasury, c.quote);
    const amount = spend < have ? spend : have;
    if (amount <= 0n) return { spent: 0n, tokens: 0n, tx: "" };
    const f = this.applySwap(c, this.treasury, "buy", amount, slippageBps, true, now());
    // the treasury never holds the coins: they're burned in the same step
    return { spent: f.grossQuote, tokens: f.tokens, tx: fakeSig() };
  }

  async payout(c: CoinRow, items: { wallet: string; amount: bigint }[]) {
    const sig = fakeSig();
    const out: { wallet: string; amount: bigint; tx: string }[] = [];
    for (const it of items) {
      if (this.bal(this.treasury, c.quote) < it.amount) break;
      this.move(this.treasury, c.quote, -it.amount);
      this.move(it.wallet, c.quote, it.amount);
      out.push({ ...it, tx: sig });
    }
    return out;
  }
}

/** Catalog symbols the demo market seeds coins on. */
export const demoQuotes = () => {
  const bySymbol = new Map(quoteCatalog["mainnet-beta"].map((q) => [q.symbol, q.mint]));
  return ["SOL", "SOL", "SOL", "SOL", "USDC", "USDC", "USDT", "NVDAX", "TSLAX", "SPYX", "AAPL", "OPENAI", "GLDX", "COINX"].map((s) => bySymbol.get(s)!).filter(Boolean);
};
