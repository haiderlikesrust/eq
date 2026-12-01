import "dotenv/config";
import { MONTRA_RPC } from "@eq/shared";

const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const demo = process.argv.includes("--demo") || env("DEMO") === "1";

export const config = {
  demo,
  port: Number(env("PORT", "4000")),
  publicUrl: env("PUBLIC_URL", `http://localhost:${env("PORT", "4000")}`).replace(/\/$/, ""),
  /** The treasury wallet's private key on Elysium (an EVM key: 64 hex characters). */
  treasuryKey: env("TREASURY_KEY"),
  /**
   * Optional: an Elysium RPC of your own for this server's reads, and for the treasury's sends if it is a Montra RPC.
   * Empty = Montra's public one. It stays on the server (it may carry a key): browsers and wallets use the public one.
   */
  rpcUrl: env("RPC_URL", MONTRA_RPC),
  /** Optional: the block to index from on a fresh database. Without it, indexing starts at the first start. */
  startBlock: env("START_BLOCK"),
  // the SQLite database and uploaded images (a Docker volume in production)
  dbPath: `${env("DATA_DIR", "data")}/${demo ? "elysium-demo.db" : "elysium.db"}`,
  uploadsDir: `${env("DATA_DIR", "data")}/uploads`,
  pinataJwt: env("PINATA_JWT"),
};

/** An RPC of your own may carry a key in its address, and RPC errors quote the address: logs show only its host. */
const ownRpc = config.rpcUrl !== MONTRA_RPC ? config.rpcUrl : "";
const ownRpcHost = (() => {
  try {
    return new URL(ownRpc).host;
  } catch {
    return "RPC_URL";
  }
})();
export const scrub = (text: string) => (ownRpc ? text.replaceAll(ownRpc, ownRpcHost) : text);

export const log = (...args: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...args.map((a) => (typeof a === "string" ? scrub(a) : a)));
