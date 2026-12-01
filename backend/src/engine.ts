import type { Balances, LaunchRequest, LaunchResponse, SwapQuote, SwapRequest, SwapResponse, SwapSide } from "@eq/shared";
import type { CoinRow } from "./db";

/** An error whose message is safe and useful to show the user. */
export class UserError extends Error {}

/**
 * The treasury can't send anything right now: an earlier transaction of its own is still on its way to Elysium, or
 * the RPC asked it to wait. The keeper ends its tick and tries again on the next one.
 */
export class Busy extends Error {}
/** This coin's move failed a few minutes ago and is resting before the next try: the keeper moves on to the next coin. */
export class Resting extends Error {}

export type Job = { name: string; ms: number; run: () => Promise<unknown> };

/**
 * What the API and the keeper need from "the chain". The demo engine applies everything to SQLite with the pool's
 * own math; the chain engine builds Montra transactions for users' wallets and sends the treasury's moves itself.
 */
export interface Engine {
  readonly demo: boolean;
  /** The one wallet every pool's fees pay: it claims them, buys back + burns, and pays refunds. */
  readonly treasury: string;
  start(): Promise<void>;
  /** Engine-specific background work (indexing). The keeper's jobs run on top. */
  jobs(): Job[];

  /** A wallet's HYPE and its balance of each token asked for. */
  balances(owner: string, tokens: string[]): Promise<Balances>;
  launch(req: LaunchRequest, metadataUri: (mint: string) => Promise<string>): Promise<LaunchResponse>;
  swapQuote(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Promise<SwapQuote>;
  swap(c: CoinRow, req: SwapRequest): Promise<SwapResponse>;
  /** Index a transaction the web app just saw land, without waiting for the poller. */
  ingest(hash: string): Promise<void>;

  // treasury moves, used by the keeper
  /** Claims the coin's accrued fees into the treasury. Returns what arrived, raw quote. */
  claimFees(c: CoinRow): Promise<{ amount: bigint; tx: string }>;
  /** Buys the coin with `spend` raw quote from the treasury and burns every coin received. */
  buyAndBurn(c: CoinRow, spend: bigint, slippageBps: number): Promise<{ spent: bigint; tokens: bigint; tx: string }>;
  /** Sends refunds in the coin's quote asset from the treasury. Returns the items that were sent. */
  payout(c: CoinRow, items: { wallet: string; amount: bigint }[]): Promise<{ wallet: string; amount: bigint; tx: string }[]>;
}

/** Wall-clock seconds, or a virtual clock while the demo seeds its market history. */
let virtualNow: number | null = null;
export const setVirtualNow = (t: number | null) => {
  virtualNow = t;
};
export const now = () => virtualNow ?? Math.floor(Date.now() / 1000);
