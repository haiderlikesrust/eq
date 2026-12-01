import { MONTRA_API, NATIVE, TAX_BPS, graduationMultiple, quoteCatalog, type Quote, type QuoteRef } from "@eq/shared";
import { config, log } from "./config";
import { all, one, run, tx, type QuoteRow } from "./db";
import { toUi } from "./curve";

/**
 * The pairs. Montra decides which assets a launch can pair with, and for each one the row a 3% launch uses: where
 * the pool opens and where it graduates. The live server reads the list, the rows and the USD prices from Montra's
 * API; the demo runs on the snapshot in the shared catalog, with prices on a gentle random walk.
 */

const upsert = (q: { mint: string; symbol: string; name: string; decimals: number; native: boolean; logo: string; usd: number; configId: number; opening: string; gradTicks: number; sort: number }, live: boolean) =>
  run(
    `INSERT INTO quote (mint, symbol, name, decimals, native, logo, usd, usd_at, available, sort, config_id, opening, grad_ticks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT(mint) DO UPDATE SET symbol = excluded.symbol, name = excluded.name, decimals = excluded.decimals, logo = excluded.logo, sort = excluded.sort,
       config_id = excluded.config_id, opening = excluded.opening, grad_ticks = excluded.grad_ticks, available = 1
       ${live ? ", usd = excluded.usd, usd_at = excluded.usd_at" : ""}`,
    q.mint,
    q.symbol,
    q.name,
    q.decimals,
    q.native,
    q.logo,
    q.usd,
    live ? Math.floor(Date.now() / 1000) : 0,
    q.sort,
    q.configId,
    q.opening,
    q.gradTicks,
  );

/** Loads the catalog snapshot, so there are pairs before the first live read (existing prices are kept). */
export function seedQuotes() {
  quoteCatalog.forEach((q, i) =>
    upsert({ mint: q.address, symbol: q.symbol, name: q.name, decimals: q.decimals, native: q.native, logo: q.logo, usd: q.refUsd, configId: q.configId, opening: q.opening, gradTicks: q.graduationTicks, sort: i }, false),
  );
}

export const quoteRow = (mint: string) => one<QuoteRow>("SELECT * FROM quote WHERE mint = ?", mint);
export const quoteDecimals = (mint: string) => quoteRow(mint)?.decimals ?? 18;
export const quoteUsd = (mint: string) => quoteRow(mint)?.usd ?? 0;

export function quoteRef(mint: string): QuoteRef {
  const q = quoteRow(mint);
  return { mint, symbol: q?.symbol ?? "?", logo: q?.logo ?? "", decimals: q?.decimals ?? 18, usd: q?.usd ?? 0 };
}

/** The market cap a coin on this pair opens at, in whole units of the pair. */
export const openingOf = (q: Pick<QuoteRow, "opening" | "decimals">) => toUi(q.opening, q.decimals);

export function listQuotes(): Quote[] {
  const counts = new Map(all<{ quote: string; n: number }>("SELECT quote, COUNT(*) AS n FROM coin GROUP BY quote").map((r) => [r.quote, r.n]));
  return all<QuoteRow>("SELECT * FROM quote ORDER BY sort ASC, symbol ASC").map((q) => {
    const openingUsd = openingOf(q) * q.usd;
    return {
      mint: q.mint,
      symbol: q.symbol,
      name: q.name,
      decimals: q.decimals,
      native: !!q.native,
      logo: q.logo,
      usd: q.usd,
      available: !!q.available,
      coins: counts.get(q.mint) ?? 0,
      openingUsd,
      graduationUsd: openingUsd * graduationMultiple(q.grad_ticks),
    };
  });
}

type MontraConfig = {
  quotes: { address: string; symbol: string; decimals: number; native: boolean; usd: number | null; enabled: boolean }[];
  configs: {
    id: number;
    quote: string;
    enabled: boolean;
    totalFeePips: number;
    earlyBuyFeeWindow: number;
    liquiditySealed: boolean;
    liquidityPolicy: string;
    graduationTicks: number;
    opening: string;
  }[];
};

/** Live USD prices and pairs: Montra's API on Elysium, a gentle random walk in the demo. */
export async function refreshPrices() {
  if (config.demo) {
    const now = Math.floor(Date.now() / 1000);
    for (const q of all<QuoteRow>("SELECT * FROM quote")) {
      const vol = q.native ? 0.004 : 0.002;
      const usd = Math.max(q.usd * (1 + (Math.random() - 0.5) * 2 * vol), 0.000001);
      run("UPDATE quote SET usd = ?, usd_at = ? WHERE mint = ?", usd, now, q.mint);
    }
    return;
  }
  const res = await fetch(`${MONTRA_API}/api/config`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Montra API ${res.status}`);
  const body = (await res.json()) as MontraConfig;
  const known = new Map(quoteCatalog.map((q) => [q.address, q]));
  const listed = new Set<string>();
  tx(() => {
    body.quotes.forEach((q, i) => {
      const mint = q.address.toLowerCase();
      // the plain 3% row for this pair: no anti-snipe fee, outside liquidity allowed
      const row = body.configs
        .filter((c) => c.quote.toLowerCase() === mint && c.enabled && c.totalFeePips === TAX_BPS * 100 && c.earlyBuyFeeWindow === 0 && !c.liquiditySealed && c.liquidityPolicy.toLowerCase() === NATIVE)
        .sort((a, b) => a.id - b.id)[0];
      if (!q.enabled || !row || !q.usd || q.usd <= 0) return;
      listed.add(mint);
      upsert({ mint, symbol: q.symbol, name: known.get(mint)?.name ?? q.symbol, decimals: q.decimals, native: q.native, logo: known.get(mint)?.logo ?? "", usd: q.usd, configId: row.id, opening: row.opening, gradTicks: row.graduationTicks, sort: i }, true);
    });
    // a pair Montra switched off, or one it can't price right now, stops taking new launches; its coins keep trading
    for (const q of all<QuoteRow>("SELECT * FROM quote WHERE available = 1")) if (!listed.has(q.mint)) run("UPDATE quote SET available = 0 WHERE mint = ?", q.mint);
  });
  if (!listed.size) log("prices: Montra lists no pair with a 3% row right now");
}
