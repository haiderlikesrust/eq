import "dotenv/config";
import type { Cluster } from "@eq/shared";

const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const demo = process.argv.includes("--demo") || env("DEMO") === "1";
// "mainnet" and "mainnet-beta" both mean mainnet; anything else is devnet
const cluster: Cluster = env("CLUSTER", "devnet").toLowerCase().startsWith("mainnet") ? "mainnet-beta" : "devnet";

export const config = {
  demo,
  cluster: (demo ? "mainnet-beta" : cluster) as Cluster,
  port: Number(env("PORT", "4000")),
  publicUrl: env("PUBLIC_URL", `http://localhost:${env("PORT", "4000")}`).replace(/\/$/, ""),
  rpc: env("RPC_URL", cluster === "mainnet-beta" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com"),
  browserRpc: env("BROWSER_RPC_URL"),
  treasuryKey: env("TREASURY_KEY"),
  // the SQLite database and uploaded images (a Docker volume in production)
  dbPath: `${env("DATA_DIR", "data")}/${demo ? "demo.db" : "equalize.db"}`,
  uploadsDir: `${env("DATA_DIR", "data")}/uploads`,
  pinataJwt: env("PINATA_JWT"),
  jupiterApi: env("JUPITER_API", "https://lite-api.jup.ag").replace(/\/$/, ""),
  jupiterKey: env("JUPITER_API_KEY"),
  priorityMicrolamports: Number(env("PRIORITY_MICROLAMPORTS", "5000")),
  pollMs: Number(env("POLL_MS", "4000")),
};

export const log = (...args: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...args);
