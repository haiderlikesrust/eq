import { COIN_DECIMALS, NATIVE_MINT } from "@eq/shared";
import { log } from "../config";
import { all, big, kvGet, kvSet, one, type CoinRow } from "../db";
import { toRaw } from "../curve";
import { setVirtualNow, type Job } from "../engine";
import { claimTick, equalizeTick, insureTick } from "../keeper";
import { getCoin } from "../ledger";
import { quoteRow } from "../prices";
import { DemoEngine, demoQuotes, randomAddress } from "./engine";

/**
 * The demo market: bot wallets that launch and trade coins on every kind of pair, so the Equalizer has profits to
 * burn against and the insurance pool has losses to refund. First it fast-forwards ~30 hours of history (with the
 * keeper running on a virtual clock), then it keeps trading live.
 */

const NAMES: [string, string, string][] = [
  ["Even Steven", "EVEN", "Every chart deserves balance."],
  ["Mochi Cat", "MOCHI", "Soft, round and pumping."],
  ["Gravity", "GRAV", "What goes up gets bought back."],
  ["Paper Hands", "PAPER", "Sold the bottom? You're covered."],
  ["Orbit", "ORBIT", "Circling the moon on a 3% fee."],
  ["Tidal", "TIDE", "Burns in, refunds out."],
  ["Lantern", "LMP", "A small light for late buyers."],
  ["Glass Frog", "GFROG", "You can see right through the treasury."],
  ["Kintsugi", "KNTSG", "Broken charts, mended with gold."],
  ["Nimbus", "NIMB", "Cloud-soft landings."],
  ["Hex Bear", "HEXB", "Six sides, zero rugs."],
  ["Quiet Pump", "QPUMP", "Shh."],
  ["Rug Insurance", "RUGI", "The name says it all."],
  ["Seesaw", "SAW", "Up, down, equalized."],
  ["Bonsai", "BONSAI", "Patient growth."],
  ["Static", "STATIC", "Just noise. Or is it?"],
];

type Profile = { hype: number; rugAt: number | null; dieAt: number };
const profiles = new Map<string, Profile>();

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;
/** Trade sizes in USD: mostly small, sometimes big. */
const sizeUsd = (hype: number) => Math.min(1_500, Math.exp(rnd(Math.log(4), Math.log(90 + hype * 400))));

export class MarketSim {
  private bots = Array.from({ length: 90 }, () => randomAddress());

  constructor(private engine: DemoEngine) {}

  async seed() {
    if (kvGet("demo:seeded")) {
      this.loadProfiles();
      return;
    }
    const start = Math.floor(Date.now() / 1000) - 30 * 3600;
    const end = Math.floor(Date.now() / 1000);
    log("demo: seeding 30 hours of market history…");
    for (const b of this.bots) this.engine.fund(b);
    // when each coin launches, and how it behaves
    const quotes = demoQuotes();
    const launches = NAMES.map(([name, symbol, description], i) => ({
      name,
      symbol,
      description,
      quote: quotes[i % quotes.length]!,
      at: start + Math.floor(rnd(0, 26 * 3600)),
      hype: i < 3 ? rnd(0.85, 1) : i < 6 ? rnd(0.55, 0.75) : rnd(0.1, 0.5),
      rug: symbol === "RUGI" || symbol === "STATIC",
    })).sort((a, b) => a.at - b.at);

    let t = start;
    let nextKeeper = start;
    let li = 0;
    while (t < end) {
      setVirtualNow(t);
      while (li < launches.length && launches[li]!.at <= t) {
        const l = launches[li++]!;
        await this.launch(l, t);
      }
      const live = all<CoinRow>("SELECT * FROM coin");
      for (const c of live) {
        const p = this.profile(c);
        // trades per minute fall off as a coin ages past its moment
        const ageH = (t - c.created_at) / 3600;
        const rate = (0.2 + p.hype * 1.1) * (t > p.dieAt ? 0.1 : 1) * Math.max(0.2, 1 - ageH / 40);
        if (Math.random() < rate / 6) this.botTrade(c.mint, t);
      }
      if (t >= nextKeeper) {
        await claimTick(this.engine);
        await equalizeTick(this.engine);
        await insureTick(this.engine);
        nextKeeper = t + 30;
      }
      t += 10;
    }
    setVirtualNow(null);
    kvSet("demo:seeded", 1);
    log(`demo: seeded ${one<{ n: number }>("SELECT COUNT(*) AS n FROM trade")?.n ?? 0} trades on ${allCoins().length} coins`);
  }

  private loadProfiles() {
    for (const c of allCoins()) this.profile(c);
  }

  private profile(c: CoinRow): Profile {
    let p = profiles.get(c.mint);
    if (!p) {
      const saved = kvGet(`demo:profile:${c.mint}`);
      p = saved ? (JSON.parse(saved) as Profile) : { hype: rnd(0.15, 0.6), rugAt: null, dieAt: c.created_at + Math.floor(rnd(6, 30) * 3600) };
      profiles.set(c.mint, p);
      kvSet(`demo:profile:${c.mint}`, JSON.stringify(p));
    }
    return p;
  }

  private async launch(l: { name: string; symbol: string; description: string; quote: string; hype: number; rug: boolean }, ts: number) {
    const cfg = await this.engine.ensureConfig(l.quote);
    const mint = randomAddress();
    const creator = pick(this.bots);
    this.engine.createCoin(
      { wallet: creator, name: l.name, symbol: l.symbol, description: l.description, image: "", quote: l.quote, initialBuy: "0", uri: "", mint, pool: randomAddress(), config: cfg.address },
      ts,
    );
    const p: Profile = {
      hype: l.hype,
      rugAt: l.rug ? ts + Math.floor(rnd(1.5, 4) * 3600) : null,
      dieAt: ts + Math.floor((l.hype > 0.8 ? rnd(20, 40) : rnd(4, 18)) * 3600),
    };
    profiles.set(mint, p);
    kvSet(`demo:profile:${mint}`, JSON.stringify(p));
    // the creator's first buy
    const q = quoteRow(l.quote)!;
    const usd = rnd(20, 120);
    try {
      this.engine.applySwap(getCoin(mint)!, creator, "buy", toRaw(usd / q.usd, q.decimals), 10_000, true, ts);
    } catch {
      // creator out of balance
    }
  }

  /** One bot trade on a coin: buy pressure follows hype and momentum; rugs dump; dead coins drift down. */
  botTrade(mint: string, ts: number) {
    const c = getCoin(mint);
    if (!c) return;
    const p = this.profile(c);
    const q = quoteRow(c.quote);
    if (!q || q.usd <= 0) return;
    const recent = all<{ side: string }>("SELECT side FROM trade WHERE coin = ? AND kind = 'trade' ORDER BY ts DESC LIMIT 8", mint);
    const momentum = recent.length ? recent.filter((r) => r.side === "buy").length / recent.length - 0.5 : 0;
    const dead = ts > p.dieAt;
    const rugging = p.rugAt !== null && ts >= p.rugAt;
    let buyP = 0.5 + p.hype * 0.18 + momentum * 0.25 - (dead ? 0.22 : 0) - (rugging ? 0.3 : 0);
    if (c.graduated) buyP -= 0.04;
    buyP = Math.min(0.85, Math.max(0.12, buyP));

    try {
      // the rug: the creator dumps everything once
      if (p.rugAt !== null && ts >= p.rugAt && !kvGet(`demo:rugged:${mint}`)) {
        kvSet(`demo:rugged:${mint}`, ts);
        const held = this.held(c.creator, mint);
        if (held > 0n) this.engine.applySwap(c, c.creator, "sell", held, 10_000, false, ts);
        return;
      }
      if (Math.random() < buyP) {
        const wallet = pick(this.bots);
        const raw = toRaw(sizeUsd(p.hype) / q.usd, q.decimals);
        const have = big(one<{ amount: string }>("SELECT amount FROM balance WHERE wallet = ? AND mint = ?", wallet, c.quote)?.amount);
        if (have < raw) this.topUp(wallet, c.quote, raw * 4n);
        this.engine.applySwap(c, wallet, "buy", raw, 10_000, Math.random() < 0.7, ts);
      } else {
        const holders = all<{ wallet: string; amount: string }>(
          "SELECT wallet, amount FROM balance WHERE mint = ? AND amount != '0' AND wallet != ?",
          mint,
          this.engine.treasury,
        ).filter((h) => this.bots.includes(h.wallet));
        if (!holders.length) return;
        const h = pick(holders);
        const share = Math.random() < 0.45 ? 1 : rnd(0.2, 0.8);
        const amount = (big(h.amount) * BigInt(Math.floor(share * 1000))) / 1000n;
        if (amount > 10n ** BigInt(COIN_DECIMALS)) this.engine.applySwap(c, h.wallet, "sell", amount, 10_000, Math.random() < 0.7, ts);
      }
    } catch {
      // a bot ran out of balance or hit a completed curve; skip
    }
  }

  private held(wallet: string, mint: string) {
    return big(one<{ amount: string }>("SELECT amount FROM balance WHERE wallet = ? AND mint = ?", wallet, mint)?.amount);
  }

  private topUp(wallet: string, mint: string, raw: bigint) {
    const have = this.held(wallet, mint);
    // bots are endlessly funded; only their PnL on coins matters
    this.engine.move(wallet, mint, raw > have ? raw - have : 0n);
  }

  /** Live trading after the seed: a trade every couple of seconds, a new coin every few minutes. */
  jobs(): Job[] {
    return [
      {
        name: "market",
        ms: 1800,
        run: async () => {
          const coins = allCoins();
          if (!coins.length) return;
          const t = Math.floor(Date.now() / 1000);
          // busier coins trade more often
          const weighted = coins.flatMap((c) => {
            const p = this.profile(c);
            const w = Math.max(1, Math.round((p.hype * 6 + (t > p.dieAt ? 0 : 3)) * (c.graduated ? 1.2 : 1)));
            return Array<string>(w).fill(c.mint);
          });
          this.botTrade(pick(weighted), t);
        },
      },
      {
        name: "fresh coins",
        ms: 4 * 60_000,
        run: async () => {
          const [name, symbol] = pick(FRESH);
          const quotes = demoQuotes();
          if (one("SELECT 1 FROM coin WHERE symbol = ?", symbol)) return;
          await this.launch({ name, symbol, description: "Fresh off the curve.", quote: pick([...quotes, NATIVE_MINT, NATIVE_MINT]), hype: rnd(0.2, 0.9), rug: Math.random() < 0.15 }, Math.floor(Date.now() / 1000));
          log(`demo: launched $${symbol}`);
        },
      },
    ];
  }
}

const allCoins = () => all<CoinRow>("SELECT * FROM coin");

const FRESH: [string, string][] = [
  ["Pebble", "PEBL"],
  ["Halo", "HALO"],
  ["Ferris", "FRS"],
  ["Comet Tail", "TAIL"],
  ["Velvet", "VLVT"],
  ["Driftwood", "DRIFT"],
  ["Marble", "MRBL"],
  ["Sundial", "SUN"],
  ["Ember Fox", "EFOX"],
  ["Ripple Duck", "RDUCK"],
];
