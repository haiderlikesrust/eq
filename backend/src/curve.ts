import { COIN_DECIMALS, SUPPLY } from "@eq/shared";

/**
 * Single-segment bonding curve, in whole units. A Meteora DBC curve built with `buildCurveWithMarketCap` is
 * concentrated liquidity L between the start and migration sqrt prices: Δquote = L·Δ√P and Δbase = L·Δ(1/√P), with L
 * chosen so the coins sold on the curve plus the coins deposited into DAMM v2 at the migration price are the whole
 * supply. The demo market trades on this; real pools do the same math on-chain and the indexer reads their state.
 */

export const SUPPLY_RAW = BigInt(SUPPLY) * 10n ** BigInt(COIN_DECIMALS);

export type CurveState = { sqrtPrice: number; liquidity: number; sqrtStart: number; sqrtMig: number };

/** The curve for a start and graduation market cap expressed in quote units. */
export function curveFor(startMcapQuote: number, gradMcapQuote: number, supply = SUPPLY) {
  const p0 = startMcapQuote / supply;
  const pm = gradMcapQuote / supply;
  const liquidity = (supply * Math.sqrt(p0) * pm) / (pm - p0);
  return {
    sqrtStart: Math.sqrt(p0),
    sqrtMig: Math.sqrt(pm),
    liquidity,
    /** Quote held by the curve when it completes, whole quote units. */
    threshold: liquidity * (Math.sqrt(pm) - Math.sqrt(p0)),
  };
}

export const priceOf = (sqrtPrice: number) => sqrtPrice * sqrtPrice;

/** Buy with `quoteIn` whole units (after fee). Before graduation the curve stops at the migration price. */
export function curveBuy(s: CurveState, quoteIn: number) {
  let next = s.sqrtPrice + quoteIn / s.liquidity;
  let used = quoteIn;
  if (next > s.sqrtMig) {
    next = s.sqrtMig;
    used = (next - s.sqrtPrice) * s.liquidity;
  }
  const out = s.liquidity * (1 / s.sqrtPrice - 1 / next);
  return { out, used, next };
}

/** Sell `baseIn` whole coins. The price can't fall below the start price. */
export function curveSell(s: CurveState, baseIn: number) {
  let next = 1 / (1 / s.sqrtPrice + baseIn / s.liquidity);
  if (next < s.sqrtStart) next = s.sqrtStart;
  const out = s.liquidity * (s.sqrtPrice - next);
  return { out, next };
}

/** Constant product (the demo's stand-in for the DAMM v2 pool after graduation), whole units. */
export function cpBuy(base: number, quote: number, quoteIn: number) {
  const out = base - (base * quote) / (quote + quoteIn);
  return { out, base: base - out, quote: quote + quoteIn };
}
export function cpSell(base: number, quote: number, baseIn: number) {
  const out = quote - (base * quote) / (base + baseIn);
  return { out, base: base + baseIn, quote: quote - out };
}

export const toRaw = (ui: number, decimals: number) => BigInt(Math.max(0, Math.floor(ui * 10 ** decimals)));
export const toUi = (raw: bigint | string, decimals: number) => Number(typeof raw === "string" ? BigInt(raw || "0") : raw) / 10 ** decimals;
