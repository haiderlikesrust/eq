import "dotenv/config";

const env = (k: string, d = "") => (process.env[k] ?? "").trim() || d;
const demo = process.argv.includes("--demo") || env("DEMO") === "1";

export const config = {
  demo,
  port: Number(env("PORT", "4000")),
  publicUrl: env("PUBLIC_URL", `http://localhost:${env("PORT", "4000")}`).replace(/\/$/, ""),
  /** The treasury wallet's private key on Elysium (an EVM key: 64 hex characters). */
  treasuryKey: env("TREASURY_KEY"),
  /** Optional: the block to index from on a fresh database. Without it, indexing starts at the first start. */
  startBlock: env("START_BLOCK"),
  // the SQLite database and uploaded images (a Docker volume in production)
  dbPath: `${env("DATA_DIR", "data")}/${demo ? "elysium-demo.db" : "elysium.db"}`,
  uploadsDir: `${env("DATA_DIR", "data")}/uploads`,
  pinataJwt: env("PINATA_JWT"),
};

export const log = (...args: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...args);
