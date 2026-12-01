import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { RpcRequestError, keccak256, type Hex } from "viem";

// The treasury's sends against a stand-in for Elysium: an account nonce, receipts, and an RPC that can take a
// transaction, refuse it, or go silent. What is being checked is that a refund is never paid twice.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "eq-test-"));
const { NATIVE } = await import("@eq/shared");
const { big, kvGet, one } = await import("../db");
const { seedQuotes } = await import("../prices");
const { seedFor, SUPPLY_RAW, toRaw } = await import("../curve");
const { Busy } = await import("../engine");
const { recordFeeClaim, recordLaunch, recordPayout, recordTrade } = await import("../ledger");
const { ChainEngine, loadTreasury } = await import("./engine");

seedQuotes();
const hype = (n: number) => toRaw(n, 18);
const WALLET = `0x${"b".repeat(40)}`;

/** A coin whose insurance pool holds 2 HYPE, with one wallet owed about 5. */
function coinWithClaim(mint: string) {
  const seed = seedFor(42.27, 28_200);
  recordLaunch({ mint, pool: `0x${mint.slice(2).padEnd(64, "0")}`, config: "2", quote: NATIVE, name: "T", symbol: "T", image: "", description: "", website: "", twitter: "", telegram: "", uri: "", creator: `0x${"c".repeat(40)}`, createdAt: 1, sqrtStart: seed.sqrtStart, sqrtGrad: seed.sqrtGrad, liquidity: seed.liquidity, threshold: hype(seed.threshold), supply: SUPPLY_RAW, hook: `0x${"d".repeat(40)}`, quoteIs0: true });
  const trade = { coin: mint, wallet: WALLET, tokenAmount: 10n ** 24n, claimable: 0n, price: 1e-8, ts: 2 };
  recordTrade({ ...trade, id: `${mint}:buy`, isBuy: true, quoteAmount: hype(10), fee: hype(0.3), tx: `${mint}buy` });
  recordTrade({ ...trade, id: `${mint}:sell`, isBuy: false, quoteAmount: hype(5), fee: hype(0.15), tx: `${mint}sell` });
  recordFeeClaim(mint, hype(4), 3, `${mint}fees`);
  return one<{ mint: string }>("SELECT * FROM coin WHERE mint = ?", mint)! as never;
}

function harness() {
  const chain = { nonce: 0, receipts: new Map<string, unknown>(), sent: [] as Hex[], rpc: "takes" as "takes" | "silent-but-takes" | "silent" | "limit" };
  const land = (hash: Hex) => {
    chain.receipts.set(hash, { status: "success", transactionHash: hash, logs: [], blockNumber: 1n });
    chain.nonce++;
  };
  const engine = new ChainEngine(loadTreasury(`0x${"1".repeat(64)}`));
  Object.assign(engine as never, {
    patience: { land: 400, poll: 10, resend: 0 },
    pub: {
      getTransactionReceipt: async ({ hash }: { hash: Hex }) => chain.receipts.get(hash) ?? Promise.reject(new Error("no receipt yet")),
      getTransactionCount: async () => chain.nonce,
      getGasPrice: async () => 1_000_000_000n,
      estimateGas: async () => 21_000n,
      getBalance: async () => hype(100),
    },
    sender: {
      sendRawTransaction: async ({ serializedTransaction }: { serializedTransaction: Hex }) => {
        const hash = keccak256(serializedTransaction);
        if (chain.rpc === "limit") throw new RpcRequestError({ body: {}, url: "rpc", error: { code: -32005, message: "limit", data: { montra: "limit", retryAfter: 1 } } });
        if (chain.rpc !== "silent" && !chain.sent.includes(hash)) chain.sent.push(hash);
        if (chain.rpc !== "takes") throw new Error("timed out");
        return hash;
      },
    },
  });
  return { engine, chain, land };
}

const claim = (mint: string) => one<{ loss: string; paid: string }>("SELECT * FROM claim WHERE coin = ? AND wallet = ?", mint, WALLET)!;
const refunds = (mint: string) => one<{ n: number }>("SELECT COUNT(*) AS n FROM payout WHERE coin = ?", mint)!.n;

test("a refund that lands is written to the ledger once, however often it is reported", async () => {
  const mint = `0x${"1".repeat(40)}`;
  const coin = coinWithClaim(mint);
  const { engine, chain, land } = harness();
  const sending = engine.payout(coin, [{ wallet: WALLET, amount: hype(1) }]);
  while (!chain.sent.length) await new Promise((r) => setTimeout(r, 2));
  land(chain.sent[0]!);
  const sent = await sending;
  assert.equal(sent.length, 1);
  assert.equal(big(claim(mint).paid), hype(1));
  // the keeper reports what the engine returned: nothing changes
  recordPayout(mint, WALLET, hype(1), 9, sent[0]!.tx);
  assert.equal(big(claim(mint).paid), hype(1));
  assert.equal(refunds(mint), 1);
  assert.equal(kvGet("chain:pending"), undefined, "nothing left in the journal");
});

test("a send that got no answer is followed, not repeated: when it lands late it counts once and the plan is redone", async () => {
  const mint = `0x${"2".repeat(40)}`;
  const coin = coinWithClaim(mint);
  const { engine, chain, land } = harness();
  chain.rpc = "silent-but-takes";
  const items = [{ wallet: WALLET, amount: hype(1) }];
  await assert.rejects(engine.payout(coin, items), Busy);
  assert.equal(big(claim(mint).paid), 0n, "not counted before it lands");
  assert.ok(kvGet("chain:pending"), "kept in the journal");

  // still on its way: asking again sends the same bytes, never a second refund
  await assert.rejects(engine.payout(coin, items), Busy);
  assert.equal(chain.sent.length, 1);

  // it lands. The next call writes it to the ledger and stops, because its own plan predates that
  chain.rpc = "takes";
  land(chain.sent[0]!);
  await assert.rejects(engine.payout(coin, items), Busy);
  assert.equal(big(claim(mint).paid), hype(1));
  assert.equal(refunds(mint), 1);
  assert.equal(chain.sent.length, 1, "one transaction in all");
  assert.equal(kvGet("chain:pending"), undefined);
});

test("a send the RPC never took is posted again as the same transaction", async () => {
  const mint = `0x${"3".repeat(40)}`;
  const coin = coinWithClaim(mint);
  const { engine, chain, land } = harness();
  chain.rpc = "silent";
  const items = [{ wallet: WALLET, amount: hype(1) }];
  await assert.rejects(engine.payout(coin, items), Busy);
  assert.equal(chain.sent.length, 0);
  const signed = (JSON.parse(kvGet("chain:pending")!) as { hashes: Hex[] }).hashes;

  chain.rpc = "takes";
  await assert.rejects(engine.payout(coin, items), Busy); // posts the journal's copy again, and waits
  assert.deepEqual(chain.sent, signed, "the very same transaction");
  land(chain.sent[0]!);
  await assert.rejects(engine.payout(coin, items), Busy);
  assert.equal(big(claim(mint).paid), hype(1));
  assert.equal(refunds(mint), 1);
});

test("a send the RPC refuses was never sent: nothing is kept, and the treasury waits as long as it was told to", async () => {
  const mint = `0x${"4".repeat(40)}`;
  const coin = coinWithClaim(mint);
  const { engine, chain } = harness();
  chain.rpc = "limit";
  await assert.rejects(engine.payout(coin, [{ wallet: WALLET, amount: hype(1) }]), Busy);
  assert.equal(chain.sent.length, 0);
  assert.equal(kvGet("chain:pending"), undefined);
  assert.equal(big(claim(mint).paid), 0n);
  chain.rpc = "takes";
  await assert.rejects(engine.payout(coin, [{ wallet: WALLET, amount: hype(1) }]), /asked the treasury to wait/);
});
