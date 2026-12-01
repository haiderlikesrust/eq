import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { config } from "./config";

/**
 * SQLite through node:sqlite. Raw token amounts are stored as decimal TEXT and handled as bigint in JS. During a
 * zero-downtime update two servers share this file for a few seconds, so every read-modify-write runs in `tx()`,
 * which takes the write lock up front (BEGIN IMMEDIATE) and waits for the other server instead of failing.
 */
mkdirSync(dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);
db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 5000;");

db.exec(`
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);

-- a pair: the asset, Montra's 3% launch row for it, and the market cap a coin opens at on that row (raw units)
CREATE TABLE IF NOT EXISTS quote (
  mint TEXT PRIMARY KEY, symbol TEXT NOT NULL, name TEXT NOT NULL, decimals INTEGER NOT NULL, native INTEGER NOT NULL DEFAULT 0,
  logo TEXT NOT NULL DEFAULT '', usd REAL NOT NULL DEFAULT 0, usd_at INTEGER NOT NULL DEFAULT 0,
  available INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
  config_id INTEGER NOT NULL DEFAULT 0, opening TEXT NOT NULL DEFAULT '0', grad_ticks INTEGER NOT NULL DEFAULT 28200
);

-- mint: the token's address; pool: its Uniswap v4 pool id; sqrt_* and liquidity describe the pool's seed in whole units
CREATE TABLE IF NOT EXISTS coin (
  mint TEXT PRIMARY KEY, pool TEXT NOT NULL, config TEXT NOT NULL, quote TEXT NOT NULL,
  hook TEXT NOT NULL DEFAULT '', quote_is0 INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL, symbol TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '', twitter TEXT NOT NULL DEFAULT '', telegram TEXT NOT NULL DEFAULT '', uri TEXT NOT NULL DEFAULT '',
  creator TEXT NOT NULL, created_at INTEGER NOT NULL, decimals INTEGER NOT NULL DEFAULT 18,
  supply TEXT NOT NULL, burned TEXT NOT NULL DEFAULT '0',
  sqrt_start REAL NOT NULL, sqrt_mig REAL NOT NULL, liquidity REAL NOT NULL, sqrt_price REAL NOT NULL,
  threshold TEXT NOT NULL, quote_reserve TEXT NOT NULL DEFAULT '0',
  graduated INTEGER NOT NULL DEFAULT 0, graduated_at INTEGER,
  price REAL NOT NULL DEFAULT 0,
  volume_usd REAL NOT NULL DEFAULT 0, trades INTEGER NOT NULL DEFAULT 0, last_trade_at INTEGER,
  fees_pending TEXT NOT NULL DEFAULT '0', fees_claimed TEXT NOT NULL DEFAULT '0',
  eq_reserve TEXT NOT NULL DEFAULT '0', eq_profit TEXT NOT NULL DEFAULT '0', eq_spent TEXT NOT NULL DEFAULT '0',
  eq_burned TEXT NOT NULL DEFAULT '0', eq_count INTEGER NOT NULL DEFAULT 0, eq_last_at INTEGER,
  ins_pool TEXT NOT NULL DEFAULT '0', ins_in TEXT NOT NULL DEFAULT '0', ins_paid TEXT NOT NULL DEFAULT '0', ins_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS coin_pool ON coin(pool);

CREATE TABLE IF NOT EXISTS trade (
  id TEXT PRIMARY KEY, coin TEXT NOT NULL, wallet TEXT NOT NULL, side TEXT NOT NULL, kind TEXT NOT NULL,
  quote_amount TEXT NOT NULL, token_amount TEXT NOT NULL, fee TEXT NOT NULL, price REAL NOT NULL, price_usd REAL NOT NULL,
  usd REAL NOT NULL, pnl TEXT, pnl_usd REAL, ts INTEGER NOT NULL, tx TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS trade_coin_ts ON trade(coin, ts);
CREATE INDEX IF NOT EXISTS trade_wallet_ts ON trade(wallet, ts);
CREATE INDEX IF NOT EXISTS trade_ts ON trade(ts);

CREATE TABLE IF NOT EXISTS position (
  coin TEXT NOT NULL, wallet TEXT NOT NULL, tokens TEXT NOT NULL DEFAULT '0', cost TEXT NOT NULL DEFAULT '0',
  realized TEXT NOT NULL DEFAULT '0', insured TEXT NOT NULL DEFAULT '0', first_at INTEGER NOT NULL, last_at INTEGER NOT NULL,
  PRIMARY KEY (coin, wallet)
);
CREATE INDEX IF NOT EXISTS position_wallet ON position(wallet);

CREATE TABLE IF NOT EXISTS claim (
  coin TEXT NOT NULL, wallet TEXT NOT NULL, loss TEXT NOT NULL DEFAULT '0', paid TEXT NOT NULL DEFAULT '0',
  queued_at INTEGER, last_paid_at INTEGER, PRIMARY KEY (coin, wallet)
);
CREATE INDEX IF NOT EXISTS claim_wallet ON claim(wallet);

CREATE TABLE IF NOT EXISTS payout (
  id INTEGER PRIMARY KEY AUTOINCREMENT, coin TEXT NOT NULL, wallet TEXT NOT NULL, amount TEXT NOT NULL,
  remaining TEXT NOT NULL, full INTEGER NOT NULL, ts INTEGER NOT NULL, tx TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'sent'
);
CREATE INDEX IF NOT EXISTS payout_coin ON payout(coin, ts);
CREATE INDEX IF NOT EXISTS payout_wallet ON payout(wallet, ts);
CREATE INDEX IF NOT EXISTS payout_tx ON payout(tx);

CREATE TABLE IF NOT EXISTS burn (
  id INTEGER PRIMARY KEY AUTOINCREMENT, coin TEXT NOT NULL, spent TEXT NOT NULL, tokens TEXT NOT NULL,
  pot_before TEXT NOT NULL, ts INTEGER NOT NULL, tx TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS burn_coin ON burn(coin, ts);
CREATE INDEX IF NOT EXISTS burn_tx ON burn(tx);

CREATE TABLE IF NOT EXISTS fee_claim (
  id INTEGER PRIMARY KEY AUTOINCREMENT, coin TEXT NOT NULL, amount TEXT NOT NULL, to_eq TEXT NOT NULL, to_ins TEXT NOT NULL,
  ts INTEGER NOT NULL, tx TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS fee_claim_tx ON fee_claim(tx);

CREATE TABLE IF NOT EXISTS notification (
  id INTEGER PRIMARY KEY AUTOINCREMENT, wallet TEXT NOT NULL, coin TEXT NOT NULL, kind TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, ts INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS notification_wallet ON notification(wallet, ts);

CREATE TABLE IF NOT EXISTS balance (wallet TEXT NOT NULL, mint TEXT NOT NULL, amount TEXT NOT NULL, PRIMARY KEY (wallet, mint));
`);

type Param = SQLInputValue | bigint | boolean | undefined;
const norm = (params: Param[]) =>
  params.map((p) => (p === undefined ? null : typeof p === "bigint" ? p.toString() : typeof p === "boolean" ? (p ? 1 : 0) : p)) as SQLInputValue[];

const cache = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
const stmt = (sql: string) => {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
};

export const run = (sql: string, ...params: Param[]) => stmt(sql).run(...norm(params));
export const one = <T>(sql: string, ...params: Param[]) => stmt(sql).get(...norm(params)) as T | undefined;
export const all = <T>(sql: string, ...params: Param[]) => stmt(sql).all(...norm(params)) as T[];

/** Runs `fn` in one transaction (nested calls join the outer one). */
let depth = 0;
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  depth++;
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  } finally {
    depth--;
  }
}

export const big = (v: unknown): bigint => {
  if (v === null || v === undefined || v === "") return 0n;
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  return BigInt(String(v));
};

export const kvGet = (k: string) => one<{ v: string }>("SELECT v FROM kv WHERE k = ?", k)?.v;
export const kvSet = (k: string, v: string | number | bigint) =>
  run("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, String(v));
export const kvDel = (k: string) => run("DELETE FROM kv WHERE k = ?", k);

export type CoinRow = {
  mint: string;
  pool: string;
  /** Montra's launch row the coin was launched on. */
  config: string;
  quote: string;
  hook: string;
  quote_is0: number;
  name: string;
  symbol: string;
  image: string;
  description: string;
  website: string;
  twitter: string;
  telegram: string;
  uri: string;
  creator: string;
  created_at: number;
  decimals: number;
  supply: string;
  burned: string;
  sqrt_start: number;
  sqrt_mig: number;
  liquidity: number;
  sqrt_price: number;
  threshold: string;
  quote_reserve: string;
  graduated: number;
  graduated_at: number | null;
  price: number;
  volume_usd: number;
  trades: number;
  last_trade_at: number | null;
  fees_pending: string;
  fees_claimed: string;
  eq_reserve: string;
  eq_profit: string;
  eq_spent: string;
  eq_burned: string;
  eq_count: number;
  eq_last_at: number | null;
  ins_pool: string;
  ins_in: string;
  ins_paid: string;
  ins_count: number;
};

export type QuoteRow = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  native: number;
  logo: string;
  usd: number;
  usd_at: number;
  available: number;
  sort: number;
  config_id: number;
  opening: string;
  grad_ticks: number;
};

export type ClaimRow = { coin: string; wallet: string; loss: string; paid: string; queued_at: number | null; last_paid_at: number | null };
export type PositionRow = { coin: string; wallet: string; tokens: string; cost: string; realized: string; insured: string; first_at: number; last_at: number };
