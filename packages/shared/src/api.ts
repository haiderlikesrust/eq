/**
 * REST API shapes shared by the backend and the web app. Raw on-chain amounts travel as decimal strings (they can
 * exceed 2^53); display values come alongside as numbers in whole units and USD. Addresses are lowercase; `mint` is
 * a coin's (or a quote asset's) token address.
 */

export type RuntimeConfig = {
  demo: boolean;
  chainId: number;
  /** Elysium's RPC, for the browser to follow a transaction with. */
  rpc: string;
  treasury: string;
  taxBps: number;
  /** How far above its opening price a coin graduates (16.77x). */
  graduationMultiple: number;
};

export type Quote = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  native: boolean;
  logo: string;
  usd: number;
  available: boolean;
  coins: number;
  /** The market cap a coin paired with this opens at, and graduates at, at the pair's price now. */
  openingUsd: number;
  graduationUsd: number;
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
  /** 0..1, how far the coin is from its opening price to graduation. */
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
  /** The coin's Uniswap v4 pool id on Montra. */
  pool: string;
  decimals: number;
  supply: number;
  /** What the pool has taken in since the opening, and what it holds at graduation, whole quote units. */
  thresholdUi: number;
  quoteReserveUi: number;
  openingMcapUsd: number;
  graduationMcapUsd: number;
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

/** A wallet's HYPE and the tokens asked for, raw. */
export type Balances = { native: string; tokens: Record<string, string> };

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

/** One transaction for the user's wallet to send. `value` is raw HYPE, as a decimal string. */
export type Call = { to: string; data: string; value: string; label: string };

/**
 * Transactions for the user's wallet to send in order, each after the last has landed (an approval, then the trade),
 * or `demo: true` when the backend already applied the action.
 */
export type TxEnvelope = { calls: Call[]; demo: boolean; hash?: string };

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
/** `mint` is the address the coin will have: it is fixed by the launcher's wallet before the launch is sent. */
export type LaunchResponse = TxEnvelope & { mint: string };

export type SwapQuote = {
  side: SwapSide;
  amountIn: string;
  amountOut: string;
  minOut: string;
  fee: string;
  feeBps: number;
  priceImpact: number;
};
export type SwapRequest = { wallet: string; side: SwapSide; amount: string; slippageBps: number };
export type SwapResponse = TxEnvelope & { quote: SwapQuote };

export type ApiError = { error: string };
