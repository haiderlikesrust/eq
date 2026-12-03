import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import {
  GRADUATION_MCAP_USD,
  START_MCAP_USD,
  TAX_BPS,
  clusters,
  isSolanaAddress,
  type ActivityItem,
  type CoinSummary,
  type LaunchRequest,
  type RuntimeConfig,
  type SwapRequest,
} from "@eq/shared";
import { config, log } from "./config";
import { all, kvGet, kvSet, one, run, type CoinRow } from "./db";
import { UserError, type Engine } from "./engine";
import { lease } from "./lease";
import { getCoin } from "./ledger";
import { listQuotes, quoteRow } from "./prices";
import {
  burns,
  candles,
  coinClaims,
  coinDetail,
  coinSummary,
  holders,
  notifications,
  payouts,
  recentTrades,
  stats,
  trades,
  walletClaims,
  walletPositions,
  walletTrades,
} from "./views";

const UPLOADS = resolve(config.uploadsDir);
mkdirSync(UPLOADS, { recursive: true });
const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

export function storeMetadata(mint: string, req: LaunchRequest) {
  const meta = {
    name: req.name,
    symbol: req.symbol,
    description: req.description,
    image: req.image,
    extensions: { website: req.website ?? "", twitter: req.twitter ?? "", telegram: req.telegram ?? "" },
  };
  kvSet(`meta:${mint}`, JSON.stringify(meta));
  return meta;
}

/** Pins the token's metadata JSON to IPFS when PINATA_JWT is set; otherwise this backend serves it. */
async function metadataUri(mint: string) {
  const meta = kvGet(`meta:${mint}`);
  if (config.pinataJwt && meta) {
    try {
      const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${config.pinataJwt}` },
        body: JSON.stringify({ pinataContent: JSON.parse(meta), pinataMetadata: { name: `${mint}.json` } }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return `https://ipfs.io/ipfs/${((await res.json()) as { IpfsHash: string }).IpfsHash}`;
    } catch (e) {
      log(`pinata: ${(e as Error).message}`);
    }
  }
  return `${config.publicUrl}/api/metadata/${mint}.json`;
}

const SORTS = ["trending", "new", "mcap", "graduating", "graduated", "pot", "insurance", "volume"] as const;
type Sort = (typeof SORTS)[number];

function sortCoins(list: CoinSummary[], sort: Sort) {
  const by = (f: (c: CoinSummary) => number) => list.sort((a, b) => f(b) - f(a));
  switch (sort) {
    case "new":
      return by((c) => c.createdAt);
    case "mcap":
      return by((c) => c.mcapUsd);
    case "graduating":
      return by((c) => (c.graduated ? -1 : c.progress));
    case "graduated":
      return list.filter((c) => c.graduated).sort((a, b) => b.mcapUsd - a.mcapUsd);
    case "pot":
      return by((c) => c.potUsd);
    case "insurance":
      return by((c) => c.insuranceUsd);
    case "volume":
      return by((c) => c.volumeUsd);
    default:
      // trending: recent volume, with a nudge for very recent activity
      return by((c) => c.volume24hUsd + (c.lastTradeAt && Date.now() / 1000 - c.lastTradeAt < 300 ? 500 : 0));
  }
}

const wallet = (c: Context) => {
  const w = c.req.param("wallet") ?? "";
  if (!isSolanaAddress(w)) throw new UserError("Invalid wallet address.");
  return w;
};

function validLaunch(body: Partial<LaunchRequest>): LaunchRequest {
  const name = String(body.name ?? "").trim();
  const symbol = String(body.symbol ?? "").trim().toUpperCase();
  if (!isSolanaAddress(body.wallet)) throw new UserError("Connect a wallet first.");
  if (name.length < 1 || name.length > 32) throw new UserError("Name must be 1–32 characters.");
  if (!/^[A-Z0-9$]{1,10}$/.test(symbol)) throw new UserError("Ticker must be 1–10 letters or numbers.");
  if (!body.quote || !quoteRow(body.quote)) throw new UserError("Pick what to pair your coin with.");
  if (!/^\d+$/.test(String(body.initialBuy ?? "0"))) throw new UserError("Invalid first buy amount.");
  const url = (s?: string) => (s && /^https?:\/\//i.test(s.trim()) ? s.trim().slice(0, 200) : "");
  return {
    wallet: body.wallet,
    name,
    symbol,
    description: String(body.description ?? "").slice(0, 600),
    image: url(body.image),
    website: url(body.website),
    twitter: url(body.twitter),
    telegram: url(body.telegram),
    quote: body.quote,
    initialBuy: String(body.initialBuy ?? "0"),
  };
}

export function api(engine: Engine) {
  const app = new Hono();
  app.use("*", cors());

  app.onError((err, c) => {
    if (err instanceof UserError) return c.json({ error: err.message }, 400);
    log(`api ${c.req.method} ${c.req.path}: ${err.message}`);
    return c.json({ error: "Something went wrong. Try again." }, 500);
  });

  /**
   * Docker's health check. A standby (the new server during an update, waiting for the old one to hand over the
   * keeper) counts as healthy: that is what lets Swarm stop the old one. A stopping server reports 503.
   */
  app.get("/api/health", (c) => {
    let ok = lease.state !== "stopping";
    try {
      one("SELECT 1");
    } catch {
      ok = false;
    }
    return c.json({ ok, state: lease.state, mode: engine.demo ? "demo" : config.cluster }, ok ? 200 : 503, { "cache-control": "no-store" });
  });

  app.get("/api/config", (c) =>
    c.json<RuntimeConfig>({
      cluster: config.cluster,
      demo: engine.demo,
      // never the backend's RPC_URL: paid RPC URLs carry their access key, and this response is public
      rpc: config.browserRpc || clusters[config.cluster].rpc,
      treasury: engine.treasury,
      startMcapUsd: START_MCAP_USD,
      graduationMcapUsd: GRADUATION_MCAP_USD,
      taxBps: TAX_BPS,
    }),
  );

  app.get("/api/stats", (c) => c.json(stats(engine.treasury)));
  app.get("/api/quotes", (c) => c.json(listQuotes()));

  /** Registers any token as a custom pair (it still has to pass Meteora's rules when its config is created). */
  app.post("/api/quotes/custom", async (c) => {
    const { mint } = await c.req.json<{ mint?: string }>();
    if (!isSolanaAddress(mint)) throw new UserError("That isn't a valid token address.");
    const known = quoteRow(mint);
    if (known) return c.json({ mint, symbol: known.symbol, decimals: known.decimals, usd: known.usd });
    const info = await engine.checkQuoteMint(mint);
    let usd = engine.demo ? 1 : 0;
    if (!engine.demo) {
      const res = await fetch(`${config.jupiterApi}/price/v3?ids=${mint}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
      const body = res?.ok ? ((await res.json()) as Record<string, { usdPrice?: number }>) : {};
      usd = body[mint]?.usdPrice ?? 0;
      if (!usd) throw new UserError("That token has no market price yet, so its curve can't be priced in USD.");
    }
    const symbol = (info.symbol ?? mint.slice(0, 4)).toUpperCase().slice(0, 10);
    run(
      "INSERT OR IGNORE INTO quote (mint, symbol, name, decimals, category, logo, usd, usd_at, sort) VALUES (?, ?, ?, ?, 'custom', '', ?, ?, 10000)",
      mint,
      symbol,
      info.name ?? symbol,
      info.decimals,
      usd,
      Math.floor(Date.now() / 1000),
    );
    return c.json({ mint, symbol, decimals: info.decimals, usd });
  });

  app.get("/api/coins", (c) => {
    const sort = (SORTS as readonly string[]).includes(c.req.query("sort") ?? "") ? (c.req.query("sort") as Sort) : "trending";
    const quote = c.req.query("quote");
    const q = (c.req.query("q") ?? "").trim().toLowerCase();
    const limit = Math.min(200, Number(c.req.query("limit") ?? 60) || 60);
    let rows = quote ? all<CoinRow>("SELECT * FROM coin WHERE quote = ?", quote) : all<CoinRow>("SELECT * FROM coin");
    if (q) rows = rows.filter((r) => r.symbol.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.mint === q);
    return c.json(sortCoins(rows.map(coinSummary), sort).slice(0, limit));
  });

  const coin = (c: Context) => {
    const row = getCoin(c.req.param("mint") ?? "");
    if (!row) throw new UserError("Coin not found.");
    return row;
  };

  app.get("/api/coins/:mint", (c) => c.json(coinDetail(coin(c))));
  app.get("/api/coins/:mint/trades", (c) => c.json(trades(coin(c).mint, Math.min(200, Number(c.req.query("limit") ?? 60)))));
  app.get("/api/coins/:mint/candles", (c) => {
    const tf = [15, 60, 300, 900, 3600].includes(Number(c.req.query("tf"))) ? Number(c.req.query("tf")) : 300;
    return c.json(candles(coin(c).mint, tf));
  });
  app.get("/api/coins/:mint/holders", (c) => c.json(holders(coin(c).mint)));
  app.get("/api/coins/:mint/burns", (c) => c.json(burns(coin(c).mint)));
  app.get("/api/coins/:mint/payouts", (c) => c.json(payouts({ coin: coin(c).mint })));
  app.get("/api/coins/:mint/claims", (c) => c.json(coinClaims(coin(c).mint)));

  app.get("/api/burns", (c) => c.json(burns(undefined, 40)));
  app.get("/api/payouts", (c) => c.json(payouts({ limit: 40 })));
  app.get("/api/activity", (c) => {
    const items: ActivityItem[] = [
      ...recentTrades(30).map((t) => ({ type: "trade" as const, ts: t.ts, data: t })),
      ...burns(undefined, 15).map((b) => ({ type: "burn" as const, ts: b.ts, data: b })),
      ...payouts({ limit: 15 }).map((p) => ({ type: "payout" as const, ts: p.ts, data: p })),
      ...all<CoinRow>("SELECT * FROM coin ORDER BY created_at DESC LIMIT 8").map((r) => ({
        type: "launch" as const,
        ts: r.created_at,
        data: { mint: r.mint, symbol: r.symbol, image: r.image, quoteSymbol: quoteRow(r.quote)?.symbol ?? "", creator: r.creator },
      })),
    ];
    return c.json(items.sort((a, b) => b.ts - a.ts).slice(0, 40));
  });

  app.get("/api/wallet/:wallet/balances", async (c) => c.json(await engine.balances(wallet(c))));
  app.get("/api/wallet/:wallet/positions", (c) => c.json(walletPositions(wallet(c))));
  app.get("/api/wallet/:wallet/claims", (c) => c.json(walletClaims(wallet(c))));
  app.get("/api/wallet/:wallet/payouts", (c) => c.json(payouts({ wallet: wallet(c), limit: 60 })));
  app.get("/api/wallet/:wallet/trades", (c) => c.json(walletTrades(wallet(c))));
  app.get("/api/wallet/:wallet/notifications", (c) => c.json(notifications(wallet(c))));
  app.post("/api/wallet/:wallet/notifications/read", (c) => {
    run("UPDATE notification SET read = 1 WHERE wallet = ?", wallet(c));
    return c.json({ ok: true });
  });

  app.post("/api/pair/setup", async (c) => {
    const { wallet: w, quote } = await c.req.json<{ wallet?: string; quote?: string }>();
    if (!isSolanaAddress(w) || !quote) throw new UserError("Connect a wallet and pick a pair.");
    return c.json(await engine.pairSetup(w, quote));
  });

  app.post("/api/launch", async (c) => {
    const req = validLaunch(await c.req.json<Partial<LaunchRequest>>());
    const res = await engine.launch(req, async (mint) => {
      storeMetadata(mint, req);
      return metadataUri(mint);
    });
    return c.json(res);
  });

  app.post("/api/swap/quote", async (c) => {
    const body = await c.req.json<{ mint: string; side: "buy" | "sell"; amount: string; slippageBps?: number }>();
    const row = getCoin(body.mint);
    if (!row) throw new UserError("Coin not found.");
    if (!/^\d+$/.test(body.amount) || body.amount === "0") throw new UserError("Enter an amount.");
    return c.json(await engine.swapQuote(row, body.side === "sell" ? "sell" : "buy", BigInt(body.amount), body.slippageBps ?? 100));
  });

  app.post("/api/swap", async (c) => {
    const body = await c.req.json<SwapRequest & { mint: string }>();
    const row = getCoin(body.mint);
    if (!row) throw new UserError("Coin not found.");
    if (!isSolanaAddress(body.wallet)) throw new UserError("Connect a wallet first.");
    if (!/^\d+$/.test(body.amount) || body.amount === "0") throw new UserError("Enter an amount.");
    const slippageBps = Math.max(10, Math.min(5_000, Number(body.slippageBps) || 100));
    return c.json(await engine.swap(row, { wallet: body.wallet, side: body.side === "sell" ? "sell" : "buy", amount: body.amount, slippageBps }));
  });

  app.post("/api/ingest", async (c) => {
    const { signature } = await c.req.json<{ signature?: string }>();
    if (signature && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) await engine.ingest(signature).catch((e) => log(`ingest: ${e.message}`));
    return c.json({ ok: true });
  });

  app.post("/api/upload", async (c) => {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new UserError("No image attached.");
    if (file.size > 4 * 1024 * 1024) throw new UserError("Images can be up to 4 MB.");
    const ext = Object.entries(IMAGE_TYPES).find(([, t]) => t === file.type)?.[0];
    if (!ext) throw new UserError("Use a PNG, JPG, WEBP or GIF.");
    const name = `${randomBytes(12).toString("hex")}${ext}`;
    writeFileSync(join(UPLOADS, name), Buffer.from(await file.arrayBuffer()));
    return c.json({ url: `${config.publicUrl}/uploads/${name}` });
  });

  app.get("/uploads/:file", (c) => {
    const file = c.req.param("file");
    if (!/^[a-f0-9]{24}\.(png|jpe?g|webp|gif)$/.test(file)) return c.notFound();
    const path = join(UPLOADS, file);
    if (!existsSync(path)) return c.notFound();
    return c.body(readFileSync(path), 200, { "content-type": IMAGE_TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" });
  });

  app.get("/api/metadata/:file", (c) => {
    const mint = c.req.param("file").replace(/\.json$/, "");
    const meta = kvGet(`meta:${mint}`);
    if (!meta) return c.notFound();
    return c.json(JSON.parse(meta));
  });

  return app;
}
