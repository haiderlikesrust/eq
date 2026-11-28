import assert from "node:assert/strict";
import { test } from "node:test";
import { applyBuy, applySell, emptyPosition, equalizerSpend, insurancePayout, lossOf, potOf, profitOf, splitFees } from "@eq/shared";

test("fees split 50/50, the odd unit to insurance", () => {
  assert.deepEqual(splitFees(101n), { equalizer: 50n, insurance: 51n });
});

test("insurance pays in full when the pool covers the loss", () => {
  assert.deepEqual(insurancePayout(200n, 300n, 1n), { amount: 200n, full: true, remaining: 0n });
});

test("insurance pays half the pool when it can't cover the loss (lost 500, pool 300 -> 150 now, 350 queued)", () => {
  assert.deepEqual(insurancePayout(500n, 300n, 1n), { amount: 150n, full: false, remaining: 350n });
});

test("insurance waits when a partial would be dust", () => {
  assert.equal(insurancePayout(500n, 3n, 10n), null);
  assert.equal(insurancePayout(500n, 0n, 1n), null);
});

test("equalizer spends min(pot, reserve), in chunks, and holds when the pot is empty", () => {
  assert.equal(equalizerSpend({ reserve: 100n, pot: 40n, maxChunk: 1000n, minChunk: 1n }), 40n);
  assert.equal(equalizerSpend({ reserve: 100n, pot: 400n, maxChunk: 1000n, minChunk: 1n }), 100n);
  assert.equal(equalizerSpend({ reserve: 5000n, pot: 4000n, maxChunk: 1000n, minChunk: 1n }), 1000n);
  assert.equal(equalizerSpend({ reserve: 100n, pot: 0n, maxChunk: 1000n, minChunk: 1n }), 0n);
  assert.equal(potOf(100n, 130n), 0n);
});

test("average cost PnL nets profit and loss per wallet", () => {
  let p = applyBuy(emptyPosition(), 1000n, 100n); // 1000 coins for 100
  const s1 = applySell(p, 500n, 80n); // half for 80 -> +30
  assert.equal(s1.pnl, 30n);
  p = s1.next;
  const s2 = applySell(p, 500n, 20n); // other half for 20 -> -30
  assert.equal(s2.pnl, -30n);
  assert.equal(s2.next.realized, 0n);
  assert.equal(profitOf(s2.next.realized), 0n);
  assert.equal(lossOf(s2.next.realized), 0n);
});

test("coins received without a buy carry zero cost: they can't create an insurable loss", () => {
  const s = applySell(emptyPosition(), 1000n, 50n);
  assert.equal(s.pnl, 50n);
});
