import type { Cluster } from "./solana";
import type { QuoteCategory } from "./quotes";

/**
 * REST API shapes shared by the backend and the web app. Raw on-chain amounts travel as decimal strings (they can
 * exceed 2^53); display values come alongside as numbers in whole units and USD.
 */

export type RuntimeConfig = {
  cluster: Cluster;
  demo: boolean;
  rpc: string;
  treasury: string;
  startMcapUsd: number;
  graduationMcapUsd: number;
  taxBps: number;
};

export type Quote = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  category: QuoteCategory;
  logo: string;
  usd: number;
  available: boolean;
  coins: number;
};

export type QuoteRef = Pick<Quote, "mint" | "symbol" | "logo" | "decimals" | "usd">;

/** One bucket's state for one coin, in the coin's quote token (whole units) and USD. */
export type Amount = { raw: string; ui: number; usd: number };

export type EqualizerState = {
  /** Profit traders have taken out of the coin (net, per wallet). */
  profitTaken: Amount;
  /** What the Equalizer has spent on buybacks so far. */
  spent: Amount;
  /** Still to equalize: profitTaken - spent. */
  pot: Amount;
  /** Fees waiting to be spent. */
  reserve: Amount;
  /** Coins bought back and burned, whole coins, and as a share of supply. */
  burnedTokens: number;
  burnedPct: number;
  buybacks: number;
  lastAt: number | null;
};

export type InsuranceState = {
  /** What the pool holds right now. */
  pool: Amount;
  /** Everything the pool has received. */
  funded: Amount;
  /** Refunds paid so far. */
  paid: Amount;
  /** Losses still waiting in the queue. */
  owed: Amount;
  claimants: number;
  payouts: number;
};

export type CoinSummary = {
  mint: string;
  name: string;
  symbol: string;
  image: string;
  quote: QuoteRef;
  creator: string;
  createdAt: number;
  priceUsd: number;
  priceQuote: number;
  mcapUsd: number;
  change24h: number;
  volume24hUsd: number;
  volumeUsd: number;
  trades: number;
  holders: number;
  /** 0..1, how far along the bonding curve the coin is. */
  progress: number;
  graduated: boolean;
  potUsd: number;
  reserveUsd: number;
  insuranceUsd: number;
  owedUsd: number;
  burnedPct: number;
  lastTradeAt: number | null;
  spark: number[];
};

export type CoinDetail = CoinSummary & {
  description: string;
  website: string;
  twitter: string;
  telegram: string;
  pool: string;
  config: string;
  dammPool: string | null;
  decimals: number;
  supply: number;
  thresholdUi: number;
  quoteReserveUi: number;
  feesClaimed: Amount;
  feesPending: Amount;
  equalizer: EqualizerState;
  insurance: InsuranceState;
};

export type TradeKind = "trade" | "buyback";

export type Trade = {
  id: string;
  coin: string;
  wallet: string;
  side: "buy" | "sell";
  kind: TradeKind;
  quoteUi: number;
  tokenUi: number;
  usd: number;
  priceUsd: number;
  pnlUi: number | null;
  pnlUsd: number | null;
  ts: number;
  tx: string;
  symbol?: string;
  image?: string;
  quoteSymbol?: string;
};

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

export type Holder = { wallet: string; tokens: number; pct: number; label?: "treasury" | "creator" | "pool" };

export type Burn = { id: number; coin: string; spentUi: number; spentUsd: number; tokens: number; potBeforeUsd: number; ts: number; tx: string; symbol?: string; image?: string; quoteSymbol?: string };

export type Payout = {
  id: number;
  coin: string;
  wallet: string;
  amountUi: number;
  amountUsd: number;
  remainingUi: number;
  remainingUsd: number;
  full: boolean;
  ts: number;
  tx: string;
  symbol?: string;
  image?: string;
  quoteSymbol?: string;
};

/** A wallet's insurance claim on one coin. */
export type Claim = {
  coin: string;
  symbol: string;
  name: string;
  image: string;
  quote: QuoteRef;
  wallet: string;
  loss: Amount;
  paid: Amount;
  owed: Amount;
  queuedAt: number | null;
  lastPaidAt: number | null;
  /** 1-based place in the coin's queue, null when nothing is owed. */
  queuePosition: number | null;
  poolUi: number;
  poolUsd: number;
};

export type PositionView = {
  coin: string;
  symbol: string;
  name: string;
  image: string;
  quote: QuoteRef;
  tokens: number;
  valueUi: number;
  valueUsd: number;
  costUi: number;
  costUsd: number;
  unrealizedUi: number;
  unrealizedUsd: number;
  realizedUi: number;
  realizedUsd: number;
  priceUsd: number;
};

export type Notification = { id: number; coin: string; kind: "refund_full" | "refund_partial" | "claim_queued" | "burn" | "launch"; title: string; body: string; ts: number; read: boolean; symbol?: string; image?: string };

export type Balances = { sol: string; tokens: Record<string, string> };

export type Stats = {
  treasury: string;
  coins: number;
  trades: number;
  traders: number;
  volumeUsd: number;
  feesUsd: number;
  burnedUsd: number;
  potUsd: number;
  reserveUsd: number;
  insurancePoolUsd: number;
  insurancePaidUsd: number;
  owedUsd: number;
  refunds: number;
  buybacks: number;
  graduated: number;
};

export type ActivityItem =
  | { type: "trade"; ts: number; data: Trade }
  | { type: "burn"; ts: number; data: Burn }
  | { type: "payout"; ts: number; data: Payout }
  | { type: "launch"; ts: number; data: { mint: string; symbol: string; image: string; quoteSymbol: string; creator: string } };

// ---------------------------------------------------------------- requests

export type SwapSide = "buy" | "sell";

/** A transaction for the user's wallet to sign (base64), or `demo: true` when the backend already applied it. */
export type TxEnvelope = { tx: string | null; demo: boolean; lastValidBlockHeight?: number; signature?: string };

export type LaunchRequest = {
  wallet: string;
  name: string;
  symbol: string;
  description: string;
  image: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  quote: string;
  /** First buy, raw quote units ("0" for none). */
  initialBuy: string;
};
export type LaunchResponse = TxEnvelope & { mint: string; pool: string };

/** Custom pairs: the launcher's wallet pays for a new quote's DBC config. */
export type PairSetup = TxEnvelope & { config: string | null; rentLamports: string };

export type SwapQuote = {
  side: SwapSide;
  amountIn: string;
  amountOut: string;
  minOut: string;
  fee: string;
  feeBps: number;
  priceImpact: number;
  venue: "dbc" | "damm";
};
export type SwapRequest = { wallet: string; side: SwapSide; amount: string; slippageBps: number };
export type SwapResponse = TxEnvelope & { quote: SwapQuote };

export type ApiError = { error: string };
