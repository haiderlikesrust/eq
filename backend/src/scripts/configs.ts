import { log } from "../config";
import { loadTreasury, ChainEngine } from "../chain/engine";
import { config } from "../config";
import { all } from "../db";
import { refreshPrices, seedQuotes } from "../prices";

/** Pre-creates DBC configs: `pnpm --filter @eq/backend setup:configs SOL USDC NVDAX`. Otherwise each is made on its first launch. */
seedQuotes();
await refreshPrices();
const engine = new ChainEngine(loadTreasury(config.treasuryKey));
await engine.start();
const wanted = process.argv.slice(2).map((s) => s.toUpperCase());
for (const q of all<{ mint: string; symbol: string }>("SELECT mint, symbol FROM quote WHERE available = 1")) {
  if (wanted.length && !wanted.includes(q.symbol)) continue;
  try {
    const cfg = await engine.ensureConfig(q.mint);
    log(`${q.symbol}: ${cfg.address}`);
  } catch (e) {
    log(`${q.symbol}: ${(e as Error).message}`);
  }
}
