import {
  COIN_DECIMALS,
  type Amount,
  type Burn,
  type Candle,
  type Claim,
  type CoinDetail,
  type CoinSummary,
  type Holder,
  type Notification,
  type Payout,
  type PositionView,
  type Stats,
  type Trade,
} from "@eq/shared";
import { all, big, one, type ClaimRow, type CoinRow, type PositionRow } from "./db";
import { toUi } from "./curve";
import { SYSTEM, claimQueue, getCoin, owedRaw, potRaw } from "./ledger";
import { quoteRef, quoteRow } from "./prices";

/** Builds the API's views from ledger rows, in whole units and USD at the quotes' live prices. */

const DAY = 86_400;
const nowS = () => Math.floor(Date.now() / 1000);

const amount = (raw: bigint | string, quote: string): Amount => {
  const q = quoteRow(quote);
  const r = typeof raw === "string" ? big(raw) : raw;
  const ui = toUi(r, q?.decimals ?? 18);
  return { raw: r.toString(), ui, usd: ui * (q?.usd ?? 0) };
};

const sparkCache = new Map<string, { last: number; cachedAt: number; v: number[]; change: number; vol: number }>();

function marketStats(c: CoinRow) {
  const hit = sparkCache.get(c.mint);
  if (hit && hit.last === (c.last_trade_at ?? 0) && Date.now() - hit.cachedAt < 120_000) return hit;
  const since = nowS() - DAY;
  const rows = all<{ ts: number; price: number; usd: number }>("SELECT ts, price, usd FROM trade WHERE coin = ? AND ts >= ? ORDER BY ts ASC", c.mint, since);
  const before = one<{ price: number }>("SELECT price FROM trade WHERE coin = ? AND ts < ? ORDER BY ts DESC LIMIT 1", c.mint, since);
  const open = before?.price ?? (c.created_at >= since ? c.sqrt_start * c.sqrt_start : rows[0]?.price ?? c.price);
  const buckets = 24;
  const v: number[] = [];
  let last = open;
  let i = 0;
  for (let b = 0; b < buckets; b++) {
    const endTs = since + ((b + 1) * DAY) / buckets;
    while (i < rows.length && rows[i]!.ts < endTs) last = rows[i++]!.price;
    v.push(last);
  }
  const change = open > 0 ? (c.price - open) / open : 0;
  const vol = rows.reduce((s, r) => s + r.usd, 0);
  const out = { last: c.last_trade_at ?? 0, cachedAt: Date.now(), v, change, vol };
  sparkCache.set(c.mint, out);
  return out;
}

export function coinSummary(c: CoinRow): CoinSummary {
  const q = quoteRef(c.quote);
  const supply = toUi(big(c.supply) - big(c.burned), c.decimals);
  const priceUsd = c.price * q.usd;
  const threshold = big(c.threshold);
  const progress = c.graduated ? 1 : threshold > 0n ? Math.min(1, Number((big(c.quote_reserve) * 10_000n) / threshold) / 10_000) : 0;
  const m = marketStats(c);
  const holders = one<{ n: number }>("SELECT COUNT(*) AS n FROM position WHERE coin = ? AND tokens != '0'", c.mint)?.n ?? 0;
  return {
    mint: c.mint,
    name: c.name,
    symbol: c.symbol,
    image: c.image,
    quote: q,
    creator: c.creator,
    createdAt: c.created_at,
    priceUsd,
    priceQuote: c.price,
    mcapUsd: priceUsd * supply,
    change24h: m.change,
    volume24hUsd: m.vol,
    volumeUsd: c.volume_usd,
    trades: c.trades,
    holders,
    progress,
    graduated: !!c.graduated,
    potUsd: amount(potRaw(c), c.quote).usd,
    reserveUsd: amount(c.eq_reserve, c.quote).usd,
    insuranceUsd: amount(c.ins_pool, c.quote).usd,
    owedUsd: amount(owedRaw(c.mint), c.quote).usd,
    burnedPct: Number((big(c.eq_burned) * 1_000_000n) / (big(c.supply) || 1n)) / 10_000,
    lastTradeAt: c.last_trade_at,
    spark: m.v,
  };
}

export function coinDetail(c: CoinRow): CoinDetail {
  const s = coinSummary(c);
  const qDec = s.quote.decimals;
  const claimants = claimQueue(c.mint).length;
  return {
    ...s,
    description: c.description,
    website: c.website,
    twitter: c.twitter,
    telegram: c.telegram,
    pool: c.pool,
    decimals: c.decimals,
    supply: toUi(big(c.supply) - big(c.burned), c.decimals),
    thresholdUi: toUi(big(c.threshold), qDec),
    quoteReserveUi: toUi(big(c.quote_reserve), qDec),
    openingMcapUsd: c.sqrt_start * c.sqrt_start * toUi(big(c.supply), c.decimals) * s.quote.usd,
    graduationMcapUsd: c.sqrt_mig * c.sqrt_mig * toUi(big(c.supply), c.decimals) * s.quote.usd,
    feesClaimed: amount(c.fees_claimed, c.quote),
    feesPending: amount(c.fees_pending, c.quote),
    equalizer: {
      profitTaken: amount(c.eq_profit, c.quote),
      spent: amount(c.eq_spent, c.quote),
      pot: amount(potRaw(c), c.quote),
      reserve: amount(c.eq_reserve, c.quote),
      burnedTokens: toUi(big(c.eq_burned), c.decimals),
      burnedPct: s.burnedPct,
      buybacks: c.eq_count,
      lastAt: c.eq_last_at,
    },
    insurance: {
      pool: amount(c.ins_pool, c.quote),
      funded: amount(c.ins_in, c.quote),
      paid: amount(c.ins_paid, c.quote),
      owed: amount(owedRaw(c.mint), c.quote),
      claimants,
      payouts: c.ins_count,
    },
  };
}

type TradeRow = {
  id: string;
  coin: string;
  wallet: string;
  side: "buy" | "sell";
  kind: "trade" | "buyback";
  quote_amount: string;
  token_amount: string;
  fee: string;
  price: number;
  price_usd: number;
  usd: number;
  pnl: string | null;
  pnl_usd: number | null;
  ts: number;
  tx: string;
};

export function tradeView(t: TradeRow, withCoin = false): Trade {
  const c = withCoin ? getCoin(t.coin) : undefined;
  const q = quoteRow(c?.quote ?? one<{ quote: string }>("SELECT quote FROM coin WHERE mint = ?", t.coin)?.quote ?? "");
  const dec = q?.decimals ?? 18;
  return {
    id: t.id,
    coin: t.coin,
    wallet: t.wallet,
    side: t.side,
    kind: t.kind,
    quoteUi: toUi(big(t.quote_amount), dec),
    tokenUi: toUi(big(t.token_amount), COIN_DECIMALS),
    usd: t.usd,
    priceUsd: t.price_usd,
    pnlUi: t.pnl === null ? null : toUi(big(t.pnl), dec),
    pnlUsd: t.pnl_usd,
    ts: t.ts,
    tx: t.tx,
    ...(c && { symbol: c.symbol, image: c.image, quoteSymbol: q?.symbol }),
  };
}

export const trades = (mint: string, limit = 60) =>
  all<TradeRow>("SELECT * FROM trade WHERE coin = ? ORDER BY ts DESC, rowid DESC LIMIT ?", mint, limit).map((t) => tradeView(t));

export const walletTrades = (wallet: string, limit = 60) =>
  all<TradeRow>("SELECT * FROM trade WHERE wallet = ? ORDER BY ts DESC, rowid DESC LIMIT ?", wallet, limit).map((t) => tradeView(t, true));

export const recentTrades = (limit = 30) =>
  all<TradeRow>("SELECT * FROM trade ORDER BY ts DESC, rowid DESC LIMIT ?", limit).map((t) => tradeView(t, true));

export function candles(mint: string, tf: number): Candle[] {
  const c = getCoin(mint);
  if (!c) return [];
  const usd = quoteRow(c.quote)?.usd ?? 0;
  const rows = all<{ ts: number; price: number; usd: number }>("SELECT ts, price, usd FROM trade WHERE coin = ? ORDER BY ts ASC, rowid ASC", mint);
  const out: Candle[] = [];
  let prevClose = c.sqrt_start * c.sqrt_start * usd;
  for (const r of rows) {
    const time = Math.floor(r.ts / tf) * tf;
    const p = r.price * usd;
    let k = out[out.length - 1];
    if (!k || k.time !== time) {
      k = { time, open: prevClose, high: Math.max(prevClose, p), low: Math.min(prevClose, p), close: p, volume: 0 };
      out.push(k);
    }
    k.high = Math.max(k.high, p);
    k.low = Math.min(k.low, p);
    k.close = p;
    k.volume += r.usd;
    prevClose = p;
  }
  return out.slice(-600);
}

export function holders(mint: string, limit = 25): Holder[] {
  const c = getCoin(mint);
  if (!c) return [];
  const supply = big(c.supply) - big(c.burned);
  return all<PositionRow>("SELECT * FROM position WHERE coin = ? AND tokens != '0'", mint)
    .map((p) => ({ wallet: p.wallet, raw: big(p.tokens) }))
    .sort((a, b) => (b.raw > a.raw ? 1 : b.raw < a.raw ? -1 : 0))
    .slice(0, limit)
    .map((p) => ({
      wallet: p.wallet,
      tokens: toUi(p.raw, c.decimals),
      pct: supply > 0n ? Number((p.raw * 1_000_000n) / supply) / 10_000 : 0,
      ...(p.wallet === c.creator ? { label: "creator" as const } : SYSTEM.has(p.wallet) ? { label: "treasury" as const } : {}),
    }));
}

type BurnRow = { id: number; coin: string; spent: string; tokens: string; pot_before: string; ts: number; tx: string };
const burnView = (b: BurnRow, withCoin: boolean): Burn => {
  const c = getCoin(b.coin)!;
  const a = amount(b.spent, c.quote);
  return {
    id: b.id,
    coin: b.coin,
    spentUi: a.ui,
    spentUsd: a.usd,
    tokens: toUi(big(b.tokens), c.decimals),
    potBeforeUsd: amount(b.pot_before, c.quote).usd,
    ts: b.ts,
    tx: b.tx,
    ...(withCoin && { symbol: c.symbol, image: c.image, quoteSymbol: quoteRow(c.quote)?.symbol }),
  };
};
export const burns = (mint?: string, limit = 30) =>
  (mint
    ? all<BurnRow>("SELECT * FROM burn WHERE coin = ? ORDER BY ts DESC, id DESC LIMIT ?", mint, limit)
    : all<BurnRow>("SELECT * FROM burn ORDER BY ts DESC, id DESC LIMIT ?", limit)
  ).map((b) => burnView(b, !mint));

type PayoutRow = { id: number; coin: string; wallet: string; amount: string; remaining: string; full: number; ts: number; tx: string };
const payoutView = (p: PayoutRow, withCoin: boolean): Payout => {
  const c = getCoin(p.coin)!;
  const a = amount(p.amount, c.quote);
  const r = amount(p.remaining, c.quote);
  return {
    id: p.id,
    coin: p.coin,
    wallet: p.wallet,
    amountUi: a.ui,
    amountUsd: a.usd,
    remainingUi: r.ui,
    remainingUsd: r.usd,
    full: !!p.full,
    ts: p.ts,
    tx: p.tx,
    ...(withCoin && { symbol: c.symbol, image: c.image, quoteSymbol: quoteRow(c.quote)?.symbol }),
  };
};
export const payouts = (opts: { coin?: string; wallet?: string; limit?: number }) => {
  const limit = opts.limit ?? 30;
  const rows = opts.coin
    ? all<PayoutRow>("SELECT * FROM payout WHERE coin = ? ORDER BY ts DESC, id DESC LIMIT ?", opts.coin, limit)
    : opts.wallet
      ? all<PayoutRow>("SELECT * FROM payout WHERE wallet = ? ORDER BY ts DESC, id DESC LIMIT ?", opts.wallet, limit)
      : all<PayoutRow>("SELECT * FROM payout ORDER BY ts DESC, id DESC LIMIT ?", limit);
  return rows.map((p) => payoutView(p, !opts.coin));
};

export function claimView(r: ClaimRow): Claim {
  const c = getCoin(r.coin)!;
  const q = quoteRef(c.quote);
  const owed = big(r.loss) - big(r.paid);
  let position: number | null = null;
  if (owed > 0n) {
    const queue = claimQueue(c.mint);
    const i = queue.findIndex((x) => x.wallet === r.wallet);
    position = i >= 0 ? i + 1 : null;
  }
  const pool = amount(c.ins_pool, c.quote);
  return {
    coin: c.mint,
    symbol: c.symbol,
    name: c.name,
    image: c.image,
    quote: q,
    wallet: r.wallet,
    loss: amount(r.loss, c.quote),
    paid: amount(r.paid, c.quote),
    owed: amount(owed > 0n ? owed : 0n, c.quote),
    queuedAt: r.queued_at,
    lastPaidAt: r.last_paid_at,
    queuePosition: position,
    poolUi: pool.ui,
    poolUsd: pool.usd,
  };
}

export const walletClaims = (wallet: string) =>
  all<ClaimRow>("SELECT * FROM claim WHERE wallet = ? AND loss != '0' ORDER BY COALESCE(queued_at, last_paid_at, 0) DESC", wallet).map(claimView);

export const coinClaims = (mint: string, limit = 25) => claimQueue(mint).slice(0, limit).map(claimView);

export function walletPositions(wallet: string): PositionView[] {
  return all<PositionRow>("SELECT * FROM position WHERE wallet = ? ORDER BY last_at DESC", wallet)
    .map((p) => {
      const c = getCoin(p.coin)!;
      const q = quoteRef(c.quote);
      const tokens = toUi(big(p.tokens), c.decimals);
      const valueUi = tokens * c.price;
      const costUi = toUi(big(p.cost), q.decimals);
      const realizedUi = toUi(big(p.realized), q.decimals);
      return {
        coin: c.mint,
        symbol: c.symbol,
        name: c.name,
        image: c.image,
        quote: q,
        tokens,
        valueUi,
        valueUsd: valueUi * q.usd,
        costUi,
        costUsd: costUi * q.usd,
        unrealizedUi: valueUi - costUi,
        unrealizedUsd: (valueUi - costUi) * q.usd,
        realizedUi,
        realizedUsd: realizedUi * q.usd,
        priceUsd: c.price * q.usd,
      };
    })
    .filter((p) => p.tokens > 0 || Math.abs(p.realizedUsd) > 0.0001);
}

type NotificationRow = { id: number; wallet: string; coin: string; kind: Notification["kind"]; title: string; body: string; ts: number; read: number };
export const notifications = (wallet: string, limit = 40): Notification[] =>
  all<NotificationRow>("SELECT * FROM notification WHERE wallet = ? ORDER BY ts DESC, id DESC LIMIT ?", wallet, limit).map((n) => {
    const c = getCoin(n.coin);
    return { id: n.id, coin: n.coin, kind: n.kind, title: n.title, body: n.body, ts: n.ts, read: !!n.read, symbol: c?.symbol, image: c?.image };
  });

let statsCache: { at: number; v: Stats } | null = null;
export function stats(treasury: string): Stats {
  if (statsCache && Date.now() - statsCache.at < 3000) return statsCache.v;
  const coins = all<CoinRow>("SELECT * FROM coin");
  const sum = (f: (c: CoinRow) => bigint) => coins.reduce((s, c) => s + amount(f(c), c.quote).usd, 0);
  const v: Stats = {
    treasury,
    coins: coins.length,
    trades: one<{ n: number }>("SELECT COUNT(*) AS n FROM trade WHERE kind = 'trade'")?.n ?? 0,
    traders: one<{ n: number }>("SELECT COUNT(DISTINCT wallet) AS n FROM trade WHERE kind = 'trade'")?.n ?? 0,
    volumeUsd: coins.reduce((s, c) => s + c.volume_usd, 0),
    feesUsd: sum((c) => big(c.fees_claimed) + big(c.fees_pending)),
    burnedUsd: sum((c) => big(c.eq_spent)),
    potUsd: sum((c) => potRaw(c)),
    reserveUsd: sum((c) => big(c.eq_reserve)),
    insurancePoolUsd: sum((c) => big(c.ins_pool)),
    insurancePaidUsd: sum((c) => big(c.ins_paid)),
    owedUsd: sum((c) => owedRaw(c.mint)),
    refunds: one<{ n: number }>("SELECT COUNT(*) AS n FROM payout")?.n ?? 0,
    buybacks: one<{ n: number }>("SELECT COUNT(*) AS n FROM burn")?.n ?? 0,
    graduated: coins.filter((c) => c.graduated).length,
  };
  statsCache = { at: Date.now(), v };
  return v;
}
