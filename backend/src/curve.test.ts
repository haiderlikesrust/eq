import assert from "node:assert/strict";
import { test } from "node:test";
import { GRADUATION_TICKS, SUPPLY, graduationMultiple, quoteCatalog } from "@eq/shared";
import { collected, curveBuy, curveSell, priceOf, seedFor, toUi } from "./curve";

const near = (a: number, b: number, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

// the figures Montra publishes for its pools: https://montramarkets.xyz/docs/trading and /docs/reference
const opening = 42.27;
const seed = seedFor(opening, GRADUATION_TICKS);
const start = { sqrtPrice: seed.sqrtStart, liquidity: seed.liquidity, sqrtStart: seed.sqrtStart };

test("graduation is 16.77x the opening price", () => {
  near(graduationMultiple(), 16.77, 1e-3);
  near(priceOf(seed.sqrtGrad) / priceOf(seed.sqrtStart), graduationMultiple());
});

test("half the supply is bought by four times the opening price", () => {
  const quote = seed.liquidity * (2 * seed.sqrtStart - seed.sqrtStart);
  const buy = curveBuy(start, quote);
  near(priceOf(buy.next) / priceOf(seed.sqrtStart), 4);
  near(buy.out, SUPPLY / 2);
});

test("reaching a multiple m takes (√m − 1) × the opening market cap, and buys 1 − 1/√m of the supply", () => {
  const m = graduationMultiple();
  near(seed.threshold, (Math.sqrt(m) - 1) * opening);
  const buy = curveBuy(start, seed.threshold);
  near(buy.next, seed.sqrtGrad);
  near(buy.out / SUPPLY, 1 - 1 / Math.sqrt(m));
  near(buy.out / SUPPLY, 0.756, 2e-3); // "76% of the supply bought out of the seed"
  near(collected({ ...start, sqrtPrice: buy.next }), seed.threshold);
});

test("selling everything that was bought returns the price to the opening, and no further", () => {
  const buy = curveBuy(start, 10);
  const sell = curveSell({ ...start, sqrtPrice: buy.next }, buy.out);
  near(sell.next, seed.sqrtStart);
  near(sell.out, 10);
  const over = curveSell({ ...start, sqrtPrice: buy.next }, buy.out * 2);
  assert.equal(over.next, seed.sqrtStart);
});

test("the catalog's HYPE row opens where Montra says it does", () => {
  const hype = quoteCatalog.find((q) => q.native)!;
  near(toUi(hype.opening, hype.decimals), 42.2716, 1e-5);
  // its start tick is 169,800: coins per HYPE at the opening
  near(SUPPLY / toUi(hype.opening, hype.decimals), 1.0001 ** 169_800, 1e-3);
});
