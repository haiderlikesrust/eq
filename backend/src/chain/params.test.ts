import assert from "node:assert/strict";
import { test } from "node:test";
import { validateConfigParameters } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { Keypair } from "@solana/web3.js";
import { GRADUATION_MCAP_USD, START_MCAP_USD } from "@eq/shared";
import { curveFor } from "../curve";
import { configParams } from "./params";

const pairs = [
  { symbol: "SOL", usd: 140, decimals: 9 },
  { symbol: "USDC", usd: 1, decimals: 6 },
  { symbol: "NVDAX", usd: 214, decimals: 8 },
  { symbol: "OPENAI", usd: 1491, decimals: 9 },
];

for (const p of pairs) {
  test(`${p.symbol} config passes Meteora's validator and matches the $2.5k -> $30k curve`, () => {
    const params = configParams(p.usd, p.decimals);
    validateConfigParameters({ ...params, leftoverReceiver: Keypair.generate().publicKey });
    const threshold = Number(params.migrationQuoteThreshold.toString()) / 10 ** p.decimals;
    const ours = curveFor(START_MCAP_USD / p.usd, GRADUATION_MCAP_USD / p.usd).threshold;
    // Meteora's builder and the demo's curve agree on what it takes to graduate (within rounding)
    assert.ok(Math.abs(threshold - ours) / ours < 0.03, `threshold ${threshold} vs ${ours}`);
  });
}
