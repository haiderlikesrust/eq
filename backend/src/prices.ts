import { GRADUATION_MCAP_USD, NATIVE_MINT, START_MCAP_USD, quoteCatalog, type Quote, type QuoteRef } from "@eq/shared";
import { config, log } from "./config";
import { all, one, run, type ConfigRow, type QuoteRow } from "./db";
import { curveFor } from "./curve";

/**
 * Loads this cluster's quote catalog into the database (new quotes are added, existing prices kept), and drops the
 * other cluster's catalog quotes left over from running on it, unless a coin already trades against one.
 */
export function seedQuotes() {
  const list = quoteCatalog[config.cluster];
  const mine = new Set(list.map((q) => q.mint));
  for (const q of quoteCatalog[config.cluster === "devnet" ? "mainnet-beta" : "devnet"])
    if (!mine.has(q.mint)) run("DELETE FROM quote WHERE mint = ? AND NOT EXISTS (SELECT 1 FROM coin WHERE coin.quote = ?)", q.mint, q.mint);
  list.forEach((q, i) => {
    run(
      `INSERT INTO quote (mint, symbol, name, decimals, category, logo, usd, usd_at, sort) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT(mint) DO UPDATE SET symbol = excluded.symbol, name = excluded.name, logo = excluded.logo, category = excluded.category, sort = excluded.sort`,
      q.mint,
      q.symbol,
      q.name,
      q.decimals,
      q.category,
      q.logo,
      q.refUsd,
      i,
    );
  });
}

export const quoteRow = (mint: string) => one<QuoteRow>("SELECT * FROM quote WHERE mint = ?", mint);
export const quoteDecimals = (mint: string) => quoteRow(mint)?.decimals ?? 9;
export const quoteUsd = (mint: string) => quoteRow(mint)?.usd ?? 0;

export function quoteRef(mint: string): QuoteRef {
  const q = quoteRow(mint);
  return { mint, symbol: q?.symbol ?? "?", logo: q?.logo ?? "", decimals: q?.decimals ?? 9, usd: q?.usd ?? 0 };
}

export function listQuotes(): Quote[] {
  const counts = new Map(all<{ quote: string; n: number }>("SELECT quote, COUNT(*) AS n FROM coin GROUP BY quote").map((r) => [r.quote, r.n]));
  return all<QuoteRow>("SELECT * FROM quote ORDER BY sort ASC, symbol ASC").map((q) => ({
    mint: q.mint,
    symbol: q.symbol,
    name: q.name,
    decimals: q.decimals,
    category: q.category as Quote["category"],
    logo: q.logo,
    usd: q.usd,
    available: !!q.available,
    coins: counts.get(q.mint) ?? 0,
  }));
}

export const activeConfig = (quote: string) =>
  one<ConfigRow>("SELECT * FROM config WHERE quote = ? AND active = 1 ORDER BY created_at DESC LIMIT 1", quote);

/** Whether a config was built for today's market cap targets. */
export const currentTargets = (c: ConfigRow) => c.start_mcap === START_MCAP_USD && c.grad_mcap === GRADUATION_MCAP_USD;

/** The curve a config was priced for, in whole quote units. */
export const configCurve = (c: Pick<ConfigRow, "quote_usd" | "start_mcap" | "grad_mcap">) =>
  curveFor(c.start_mcap / c.quote_usd, c.grad_mcap / c.quote_usd);

/** Live USD prices: Jupiter's price API on a real cluster, a gentle random walk in the demo. */
export async function refreshPrices() {
  const quotes = all<QuoteRow>("SELECT * FROM quote");
  const now = Math.floor(Date.now() / 1000);
  if (config.demo) {
    for (const q of quotes) {
      const vol = q.category === "currency" ? 0.0003 : q.mint === NATIVE_MINT ? 0.004 : 0.002;
      const usd = Math.max(q.usd * (1 + (Math.random() - 0.5) * 2 * vol), 0.000001);
      run("UPDATE quote SET usd = ?, usd_at = ? WHERE mint = ?", usd, now, q.mint);
    }
    return;
  }
  if (config.cluster === "devnet") {
    // devnet tokens have no market; mirror mainnet's SOL and USDC
    const ids = { [NATIVE_MINT]: NATIVE_MINT, EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" };
    const prices = await jupPrices(Object.values(ids)).catch(() => ({}) as Record<string, number>);
    if (prices[NATIVE_MINT]) run("UPDATE quote SET usd = ?, usd_at = ? WHERE mint = ?", prices[NATIVE_MINT], now, NATIVE_MINT);
    return;
  }
  for (let i = 0; i < quotes.length; i += 50) {
    const chunk = quotes.slice(i, i + 50);
    try {
      const prices = await jupPrices(chunk.map((q) => q.mint));
      for (const q of chunk) if (prices[q.mint]) run("UPDATE quote SET usd = ?, usd_at = ? WHERE mint = ?", prices[q.mint], now, q.mint);
    } catch (e) {
      log(`prices: ${(e as Error).message}`);
    }
  }
}

async function jupPrices(mints: string[]): Promise<Record<string, number>> {
  const res = await fetch(`${config.jupiterApi}/price/v3?ids=${mints.join(",")}`, {
    headers: config.jupiterKey ? { "x-api-key": config.jupiterKey } : {},
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Jupiter price ${res.status}`);
  const body = (await res.json()) as Record<string, { usdPrice?: number } | null>;
  const out: Record<string, number> = {};
  for (const [mint, v] of Object.entries(body)) if (v?.usdPrice && v.usdPrice > 0) out[mint] = v.usdPrice;
  return out;
}
