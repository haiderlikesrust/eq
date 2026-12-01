import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { RpcRequestError, decodeFunctionData, encodeFunctionData, toFunctionSelector, zeroHash } from "viem";
import { factoryAbi, routerAbi } from "./abi";

// the engine opens the database on import: give it a throwaway one
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "eq-test-"));
const { big, kvGet, kvSet } = await import("../db");
const { ChainEngine, loadTreasury, rpcHost } = await import("./engine");

const treasury = "0x2222222222222222222222222222222222222222";

test("a launch is Montra's factory call, with the treasury as the wallet the pool's fees pay", () => {
  const data = encodeFunctionData({
    abi: factoryAbi,
    functionName: "launch",
    args: [
      {
        name: "Even Steven",
        symbol: "EVEN",
        metadataURI: "https://example.com/even.json",
        profile: { logo: "", description: "", socials: { telegram: "", twitter: "", discord: "", website: "", extra: "" } },
        configId: 2n,
        supply: 0n,
        salt: zeroHash,
        feeRecipients: [treasury],
        feeShares: [10_000],
        firstBuyAmount: 0n,
        firstBuyMinOut: 0n,
        permit: { deadline: 0n, v: 0, r: zeroHash, s: zeroHash },
      },
    ],
  });
  // the selector Montra's contract reference gives for LaunchFactory.launch
  assert.equal(data.slice(0, 10), "0x579ba2d5");
  const [p] = decodeFunctionData({ abi: factoryAbi, data }).args as unknown as [{ feeRecipients: string[]; feeShares: number[]; configId: bigint }];
  assert.deepEqual([...p.feeRecipients], [treasury]);
  assert.deepEqual([...p.feeShares], [10_000]);
  assert.equal(p.configId, 2n);
});

test("a trade is the router's exact-input swap", () => {
  const swap = routerAbi.find((x) => x.type === "function" && x.name === "swapExactIn")!;
  assert.equal(toFunctionSelector(swap), toFunctionSelector("swapExactIn(((address,address,uint24,int24,address),bool,uint128,uint128,address,uint256))"));
});

test("the treasury key must be an EVM key", () => {
  assert.throws(() => loadTreasury("4Zx9mBq7"), /64 hex characters/);
  assert.throws(() => loadTreasury(""), /64 hex characters/);
  const key = `0x${"1".repeat(64)}`;
  assert.equal(loadTreasury(key).address, loadTreasury(key.slice(2)).address);
});

test("RPC_URL must be a web address, and it is named by its host", () => {
  assert.equal(rpcHost("https://rpc.example.com/v1/secret-key"), "rpc.example.com");
  assert.throws(() => rpcHost("rpc.example.com"), /RPC_URL must be/);
  assert.throws(() => rpcHost("wss://rpc.example.com"), /RPC_URL must be/);
});

test("a node that answers log queries for fewer blocks is asked in smaller ranges, and nothing is skipped", async () => {
  const engine = new ChainEngine(loadTreasury(`0x${"1".repeat(64)}`));
  const answered: [bigint, bigint][] = [];
  let refused = 0;
  Object.assign(engine as never, {
    hooks: new Set([`0x${"d".repeat(40)}`]),
    pub: {
      getBlockNumber: async () => 200_000n,
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        if (toBlock - fromBlock + 1n > 10_000n) {
          refused++;
          throw new RpcRequestError({ body: {}, url: "rpc", error: { code: -32602, message: "block range too large" } });
        }
        answered.push([fromBlock, toBlock]);
        return [];
      },
    },
  });
  kvSet("chain:cursor", 0n);
  await engine.sync();
  assert.equal(big(kvGet("chain:cursor")), 200_000n);
  assert.ok(refused > 0 && refused < 8, "it settles on a range the node takes");
  // the ranges read cover every block once, in order
  let next = 1n;
  for (const [from, to] of answered) {
    assert.equal(from, next);
    next = to + 1n;
  }
  assert.equal(next, 200_001n);

  // a node that doesn't answer at all is not a reason to shrink the range
  Object.assign(engine as never, { pub: { getBlockNumber: async () => 300_000n, getLogs: async () => Promise.reject(new Error("timed out")) } });
  await assert.rejects(engine.sync(), /timed out/);
  assert.equal(big(kvGet("chain:cursor")), 200_000n);
});
