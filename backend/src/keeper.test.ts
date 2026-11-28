import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// a throwaway database for this run
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "eq-test-"));
process.env.DEMO = "1";

const { NATIVE_MINT } = await import("@eq/shared");
const { big, one } = await import("./db");
const { seedQuotes } = await import("./prices");
const { DemoEngine } = await import("./demo/engine");
const { getCoin, potRaw, claimQueue } = await import("./ledger");
const { claimTick, equalizeTick, insureTick } = await import("./keeper");
const { toRaw } = await import("./curve");

seedQuotes();
const engine = new DemoEngine();
await engine.start();

const A = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const B = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const C = "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC";
const sol = (n: number) => toRaw(n, 9);
const held = (w: string, mint: string) => big(one<{ amount: string }>("SELECT amount FROM balance WHERE wallet = ? AND mint = ?", w, mint)?.amount);

test("launch -> profit feeds the pot -> buyback burns it; loss -> claim -> refund", async () => {
  const { mint } = await engine.launch(
    { wallet: C, name: "Test", symbol: "TEST", description: "", image: "", quote: NATIVE_MINT, initialBuy: "0" },
    async () => "",
  );
  const coin = () => getCoin(mint)!;

  // A buys early, B buys after (price up), A sells into B's buy: profit
  await engine.swap(coin(), { wallet: A, side: "buy", amount: sol(2).toString(), slippageBps: 100 });
  await engine.swap(coin(), { wallet: B, side: "buy", amount: sol(5).toString(), slippageBps: 100 });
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
