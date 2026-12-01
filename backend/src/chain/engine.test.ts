import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { decodeFunctionData, encodeFunctionData, toFunctionSelector, zeroHash } from "viem";
import { factoryAbi, routerAbi } from "./abi";

// the engine opens the database on import: give it a throwaway one
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "eq-test-"));
const { loadTreasury } = await import("./engine");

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
