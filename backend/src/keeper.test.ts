import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// a throwaway database for this run
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "eq-test-"));
process.env.DEMO = "1";

const { NATIVE } = await import("@eq/shared");
const { big, one } = await import("./db");
const { seedQuotes } = await import("./prices");
const { DemoEngine } = await import("./demo/engine");
const { getCoin, potRaw, claimQueue } = await import("./ledger");
const { claimTick, equalizeTick, insureTick } = await import("./keeper");
const { toRaw } = await import("./curve");

seedQuotes();
const engine = new DemoEngine();
await engine.start();

const A = `0x${"a".repeat(40)}`;
const B = `0x${"b".repeat(40)}`;
const C = `0x${"c".repeat(40)}`;
const hype = (n: number) => toRaw(n, 18);
const held = (w: string, mint: string) => big(one<{ amount: string }>("SELECT amount FROM balance WHERE wallet = ? AND mint = ?", w, mint)?.amount);

test("launch -> profit feeds the pot -> buyback burns it; loss -> claim -> refund", async () => {
  const { mint } = await engine.launch(
    { wallet: C, name: "Test", symbol: "TEST", description: "", image: "", quote: NATIVE, initialBuy: "0" },
    async () => "",
  );
  const coin = () => getCoin(mint)!;
  assert.equal(coin().decimals, 18);

  // A buys early, B buys after (price up), A sells into B's buy: profit
  await engine.swap(coin(), { wallet: A, side: "buy", amount: hype(2).toString(), slippageBps: 100 });
  await engine.swap(coin(), { wallet: B, side: "buy", amount: hype(5).toString(), slippageBps: 100 });
  await engine.swap(coin(), { wallet: A, side: "sell", amount: held(A, mint).toString(), slippageBps: 100 });
  const pot = potRaw(coin());
  assert.ok(pot > 0n, "A's profit is in the pot");

  // B sells at a loss: a claim is queued
  await engine.swap(coin(), { wallet: B, side: "sell", amount: held(B, mint).toString(), slippageBps: 100 });
  const queue = claimQueue(mint);
  assert.equal(queue.length, 1);
  assert.equal(queue[0]!.wallet, B);
  const owed = big(queue[0]!.loss);
  assert.ok(owed > 0n);

  // every trade paid 3%; Montra kept 0.4% of the trade and the other 2.6% waits for the treasury
  const fees = one<{ fee: string; volume: string }>("SELECT SUM(CAST(fee AS REAL)) AS fee, SUM(CAST(quote_amount AS REAL)) AS volume FROM trade WHERE coin = ?", mint)!;
  assert.ok(Math.abs(Number(fees.fee) / Number(fees.volume) - 0.03) < 1e-6, "3% of the volume");
  assert.ok(Math.abs(Number(coin().fees_pending) / Number(fees.volume) - 0.026) < 1e-6, "2.6% of the volume is the treasury's");

  // claim: fees split 50/50 into the reserve and the pool
  await claimTick(engine);
  const afterClaim = coin();
  assert.ok(big(afterClaim.eq_reserve) > 0n && big(afterClaim.ins_pool) > 0n);
  const diff = big(afterClaim.ins_pool) - big(afterClaim.eq_reserve);
  assert.ok(diff === 0n || diff === 1n, "half and half");

  // equalize: spends the reserve (the pot is bigger) and burns what it bought
  const supplyBefore = big(coin().burned);
  await equalizeTick(engine);
  assert.ok(big(coin().burned) > supplyBefore, "coins burned");
  assert.ok(potRaw(coin()) < pot, "pot went down");
  assert.ok(!one("SELECT 1 FROM balance WHERE wallet = ? AND mint = ? AND amount != '0'", engine.treasury, mint), "the treasury holds none");

  // insure: the pool is much smaller than B's loss, so B gets half of it and the rest stays queued
  const pool = big(coin().ins_pool);
  assert.ok(pool < owed);
  await insureTick(engine);
  const claim = one<{ loss: string; paid: string; queued_at: number | null }>("SELECT * FROM claim WHERE coin = ? AND wallet = ?", mint, B)!;
  assert.equal(big(claim.paid), pool / 2n);
  assert.ok(claim.queued_at !== null, "rest still queued");
  const note = one<{ kind: string }>("SELECT kind FROM notification WHERE wallet = ? ORDER BY id DESC LIMIT 1", B);
  assert.equal(note?.kind, "refund_partial");
});

test("a treasury transaction is written to the ledger once, however many times it is reported", async () => {
  const { recordFeeClaim, recordBurn, recordPayout } = await import("./ledger");
  const { mint } = await engine.launch({ wallet: C, name: "Once", symbol: "ONCE", description: "", image: "", quote: NATIVE, initialBuy: "0" }, async () => "");
  const coin = () => getCoin(mint)!;
  await engine.swap(coin(), { wallet: A, side: "buy", amount: hype(3).toString(), slippageBps: 100 });
  await engine.swap(coin(), { wallet: B, side: "buy", amount: hype(1).toString(), slippageBps: 100 });
  await engine.swap(coin(), { wallet: B, side: "sell", amount: held(B, mint).toString(), slippageBps: 100 });

  recordFeeClaim(mint, 1000n, 1, "0xclaim");
  recordFeeClaim(mint, 1000n, 2, "0xclaim");
  assert.equal(big(coin().fees_claimed), 1000n);

  recordBurn(mint, 100n, 5n, 1, "0xbuy");
  recordBurn(mint, 100n, 5n, 2, "0xbuy");
  assert.equal(big(coin().eq_spent), 100n);
  assert.equal(coin().eq_count, 1);

  recordPayout(mint, B, 50n, 1, "0xrefund");
  recordPayout(mint, B, 50n, 2, "0xrefund");
  assert.equal(big(coin().ins_paid), 50n);
});
