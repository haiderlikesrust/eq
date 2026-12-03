import type { Balances, LaunchRequest, LaunchResponse, PairSetup, SwapQuote, SwapRequest, SwapResponse, SwapSide } from "@eq/shared";
import type { CoinRow, ConfigRow } from "./db";

/** An error whose message is safe and useful to show the user. */
export class UserError extends Error {}

export type Job = { name: string; ms: number; run: () => Promise<unknown> };

/**
 * What the API and the keeper need from "the chain". The demo engine applies everything to SQLite with the same
 * curve math; the chain engine builds Meteora transactions and signs treasury moves with the treasury key.
 */
export interface Engine {
  readonly demo: boolean;
  /** The one wallet that claims every pool's fees, buys back + burns, and pays refunds. */
  readonly treasury: string;
  start(): Promise<void>;
  /** Engine-specific background work (indexing, migration). The keeper's jobs run on top. */
  jobs(): Job[];

  balances(owner: string): Promise<Balances>;
  ensureConfig(quote: string): Promise<ConfigRow>;
  checkQuoteMint(mint: string): Promise<{ decimals: number; symbol?: string; name?: string }>;
  pairSetup(wallet: string, quote: string): Promise<PairSetup>;
  launch(req: LaunchRequest, metadataUri: (mint: string) => Promise<string>): Promise<LaunchResponse>;
  swapQuote(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Promise<SwapQuote>;
  swap(c: CoinRow, req: SwapRequest): Promise<SwapResponse>;
  /** Index a transaction the web app just confirmed, without waiting for the poller. */
  ingest(signature: string): Promise<void>;

  // treasury moves, used by the keeper
  /** Claims the coin's accrued fees into the treasury. Returns what arrived, raw quote. */
  claimFees(c: CoinRow): Promise<{ amount: bigint; tx: string }>;
  /** Buys the coin with `spend` raw quote from the treasury and burns every coin received. */
  buyAndBurn(c: CoinRow, spend: bigint, slippageBps: number): Promise<{ spent: bigint; tokens: bigint; tx: string }>;
  /** Sends refunds in the coin's quote token from the treasury. Returns the items that were sent. */
  payout(c: CoinRow, items: { wallet: string; amount: bigint }[]): Promise<{ wallet: string; amount: bigint; tx: string }[]>;
}

/** Wall-clock seconds, or a virtual clock while the demo seeds its market history. */
let virtualNow: number | null = null;
export const setVirtualNow = (t: number | null) => {
  virtualNow = t;
};
export const now = () => virtualNow ?? Math.floor(Date.now() / 1000);
