"use client";

import { useQuery } from "@tanstack/react-query";
import type {
  ActivityItem,
  Balances,
  Burn,
  Candle,
  Claim,
  CoinDetail,
  CoinSummary,
  Holder,
  LaunchRequest,
  LaunchResponse,
  Notification,
  Payout,
  PositionView,
  Quote,
  RuntimeConfig,
  Stats,
  SwapQuote,
  SwapRequest,
  SwapResponse,
  Trade,
} from "@eq/shared";

/** Same origin: the site forwards /api/* and /uploads/* to the backend (next.config.ts). */
export const API_URL = "";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}
const post = <T>(path: string, body: unknown) => req<T>(path, { method: "POST", body: JSON.stringify(body) });

export const client = {
  config: () => req<RuntimeConfig>("/api/config"),
  stats: () => req<Stats>("/api/stats"),
  quotes: () => req<Quote[]>("/api/quotes"),
  coins: (p: { sort?: string; quote?: string; q?: string; limit?: number }) => {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);
    return req<CoinSummary[]>(`/api/coins?${qs}`);
  },
  coin: (mint: string) => req<CoinDetail>(`/api/coins/${mint}`),
  trades: (mint: string) => req<Trade[]>(`/api/coins/${mint}/trades?limit=80`),
  candles: (mint: string, tf: number) => req<Candle[]>(`/api/coins/${mint}/candles?tf=${tf}`),
  holders: (mint: string) => req<Holder[]>(`/api/coins/${mint}/holders`),
  burns: (mint?: string) => req<Burn[]>(mint ? `/api/coins/${mint}/burns` : "/api/burns"),
  payouts: (mint?: string) => req<Payout[]>(mint ? `/api/coins/${mint}/payouts` : "/api/payouts"),
  coinClaims: (mint: string) => req<Claim[]>(`/api/coins/${mint}/claims`),
  activity: () => req<ActivityItem[]>("/api/activity"),
  balances: (w: string, tokens: string[] = []) => req<Balances>(`/api/wallet/${w}/balances${tokens.length ? `?tokens=${tokens.join(",")}` : ""}`),
  positions: (w: string) => req<PositionView[]>(`/api/wallet/${w}/positions`),
  claims: (w: string) => req<Claim[]>(`/api/wallet/${w}/claims`),
  walletPayouts: (w: string) => req<Payout[]>(`/api/wallet/${w}/payouts`),
  walletTrades: (w: string) => req<Trade[]>(`/api/wallet/${w}/trades`),
  notifications: (w: string) => req<Notification[]>(`/api/wallet/${w}/notifications`),
  readNotifications: (w: string) => post<{ ok: true }>(`/api/wallet/${w}/notifications/read`, {}),
  launch: (r: LaunchRequest) => post<LaunchResponse>("/api/launch", r),
  swapQuote: (p: { mint: string; side: "buy" | "sell"; amount: string; slippageBps: number }) => post<SwapQuote>("/api/swap/quote", p),
  swap: (p: SwapRequest & { mint: string }) => post<SwapResponse>("/api/swap", p),
  ingest: (hash: string) => post<{ ok: true }>("/api/ingest", { hash }),
  upload: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`${API_URL}/api/upload`, { method: "POST", body: form });
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !body.url) throw new Error(body.error ?? "Upload failed");
    return body.url;
  },
};

// ---------------------------------------------------------------- hooks

const live = (ms: number) => ({ refetchInterval: ms, refetchIntervalInBackground: false });

export const useConfig = () => useQuery({ queryKey: ["config"], queryFn: client.config, staleTime: 60_000 });
export const useStats = () => useQuery({ queryKey: ["stats"], queryFn: client.stats, ...live(6_000) });
export const useQuotes = () => useQuery({ queryKey: ["quotes"], queryFn: client.quotes, staleTime: 30_000 });
export const useCoins = (p: { sort?: string; quote?: string; q?: string; limit?: number }) =>
  useQuery({ queryKey: ["coins", p], queryFn: () => client.coins(p), ...live(8_000), placeholderData: (prev) => prev });
export const useCoin = (mint: string) => useQuery({ queryKey: ["coin", mint], queryFn: () => client.coin(mint), ...live(4_000) });
export const useTrades = (mint: string) => useQuery({ queryKey: ["trades", mint], queryFn: () => client.trades(mint), ...live(4_000) });
export const useCandles = (mint: string, tf: number) =>
  useQuery({ queryKey: ["candles", mint, tf], queryFn: () => client.candles(mint, tf), ...live(5_000), placeholderData: (prev) => prev });
export const useHolders = (mint: string) => useQuery({ queryKey: ["holders", mint], queryFn: () => client.holders(mint), ...live(10_000) });
export const useBurns = (mint?: string) => useQuery({ queryKey: ["burns", mint ?? "all"], queryFn: () => client.burns(mint), ...live(6_000) });
export const usePayouts = (mint?: string) => useQuery({ queryKey: ["payouts", mint ?? "all"], queryFn: () => client.payouts(mint), ...live(6_000) });
export const useCoinClaims = (mint: string) => useQuery({ queryKey: ["coin-claims", mint], queryFn: () => client.coinClaims(mint), ...live(8_000) });
export const useActivity = () => useQuery({ queryKey: ["activity"], queryFn: client.activity, ...live(5_000) });

const useWalletQuery = <T>(key: string, w: string | undefined, fn: (w: string) => Promise<T>, ms = 8_000) =>
  useQuery({ queryKey: [key, w], queryFn: () => fn(w!), enabled: !!w, ...live(ms) });

/** The wallet's HYPE, and its balance of each token named (a coin's address, a pair's). */
export const useBalances = (w?: string, tokens: string[] = []) =>
  useQuery({ queryKey: ["balances", w, tokens.join(",")], queryFn: () => client.balances(w!, tokens), enabled: !!w, ...live(10_000) });
export const usePositions = (w?: string) => useWalletQuery("positions", w, client.positions);
export const useClaims = (w?: string) => useWalletQuery("claims", w, client.claims);
export const useWalletPayouts = (w?: string) => useWalletQuery("wallet-payouts", w, client.walletPayouts);
export const useWalletTrades = (w?: string) => useWalletQuery("wallet-trades", w, client.walletTrades);
export const useNotifications = (w?: string) => useWalletQuery("notifications", w, client.notifications, 6_000);
