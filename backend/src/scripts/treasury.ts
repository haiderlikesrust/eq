import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Keypair } from "@solana/web3.js";
import { config } from "../config";
import { loadTreasury } from "../chain/engine";

/** Creates the treasury keypair (data/treasury.json) if there is none, and prints its address. */
const path = config.treasuryKey;
if (!existsSync(path) && !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(path)) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  console.log(`created ${path} — back it up: it controls every pool's fees, the Equalizer and the insurance pools.`);
}
const kp = loadTreasury(path);
console.log(`treasury: ${kp.publicKey.toBase58()}`);
console.log("Fund it with ~0.5 SOL for config rent and the keeper's transactions.");
