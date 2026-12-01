import { COIN_DECIMALS, SUPPLY } from "@eq/shared";

/**
 * A Montra pool's seed, in whole units. At launch the whole supply is placed in the coin's Uniswap v4 pool as one
 * position from the opening price up to the highest price the pool can express, and it is never taken out. With
 * liquidity L = supply·√p0, a buy of Δq quote moves √p by Δq / L and pays out L·Δ(1/√p) coins; a sale runs the same
 * line backwards and can't take the price under the opening. Half the supply is bought by 4x the opening price, and
 * each doubling of the price takes about 1.41x the buying of the one before. Graduation is a line on that same
 * position, not the end of it. The demo market trades on this; real pools do the same math on-chain and the indexer
 * reads their state.
 */

export const SUPPLY_RAW = BigInt(SUPPLY) * 10n ** BigInt(COIN_DECIMALS);

export type CurveState = { sqrtPrice: number; liquidity: number; sqrtStart: number };

/** The seed for an opening market cap in whole quote units, and the line it graduates at. */
export function seedFor(openingMcap: number, graduationTicks: number, supply = SUPPLY) {
  const sqrtStart = Math.sqrt(openingMcap / supply);
  const sqrtGrad = sqrtStart * 1.0001 ** (graduationTicks / 2);
  const liquidity = supply * sqrtStart;
  return {
    sqrtStart,
    sqrtGrad,
    liquidity,
    /** Quote the pool has taken in when it graduates: (√multiple − 1) × the opening market cap. */
    threshold: liquidity * (sqrtGrad - sqrtStart),
  };
}

export const priceOf = (sqrtPrice: number) => sqrtPrice * sqrtPrice;

/** Quote the seed has taken in at a price: what a progress bar to graduation counts. */
export const collected = (s: CurveState) => Math.max(0, s.liquidity * (s.sqrtPrice - s.sqrtStart));

/** Buy with `quoteIn` whole units (after the fee). */
export function curveBuy(s: CurveState, quoteIn: number) {
  const next = s.sqrtPrice + quoteIn / s.liquidity;
  return { out: s.liquidity * (1 / s.sqrtPrice - 1 / next), next };
}

/** Sell `baseIn` whole coins. The price can't fall below the opening price. */
export function curveSell(s: CurveState, baseIn: number) {
  let next = 1 / (1 / s.sqrtPrice + baseIn / s.liquidity);
  if (next < s.sqrtStart) next = s.sqrtStart;
  return { out: s.liquidity * (s.sqrtPrice - next), next };
}

export const toRaw = (ui: number, decimals: number) => BigInt(Math.max(0, Math.floor(ui * 10 ** decimals)));
export const toUi = (raw: bigint | string, decimals: number) => Number(typeof raw === "string" ? BigInt(raw || "0") : raw) / 10 ** decimals;
