import { randomBytes } from "node:crypto";
import {
  BaseError,
  ContractFunctionRevertedError,
  ExecutionRevertedError,
  HttpRequestError,
  InsufficientFundsError,
  RpcRequestError,
  createPublicClient,
  decodeErrorResult,
  defineChain,
  encodeFunctionData,
  formatEther,
  getAbiItem,
  http,
  keccak256,
  maxUint256,
  parseEventLogs,
  stringToHex,
  zeroHash,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import {
  CHAIN_ID,
  CHAIN_NAME,
  COIN_DECIMALS,
  MONTRA_REGISTRY,
  MONTRA_RPC,
  NATIVE,
  NATIVE_SYMBOL,
  TAX_BPS,
  isAddress,
  mediaUrl,
  type Balances,
  type Call,
  type LaunchRequest,
  type LaunchResponse,
  type SwapQuote,
  type SwapRequest,
  type SwapResponse,
  type SwapSide,
} from "@eq/shared";
import { config, log } from "../config";
import { collected, curveBuy, curveSell, priceOf, toRaw, toUi } from "../curve";
import { all, big, kvDel, kvGet, kvSet, run, type CoinRow } from "../db";
import { Busy, Resting, UserError, now, type Engine, type Job } from "../engine";
import { lease } from "../lease";
import { coinByPool, getCoin, markGraduated, recordBurn, recordFeeClaim, recordLaunch, recordPayout, recordTrade, setSystemWallets } from "../ledger";
import { quoteRow, refreshPrices } from "../prices";
import { factoryAbi, errorsAbi, hookAbi, lensAbi, poolManagerAbi, registryAbi, routerAbi, tokenAbi } from "./abi";

/**
 * Equalize on Elysium, through Montra.
 *
 *  - A launch is one call to Montra's factory that names the treasury as the wallet the pool's fees pay.
 *  - A trade is one swap through Montra's router. Users sign in their own wallets; this engine only builds the calls.
 *  - The indexer finds Equalize's pools by that fee recipient, then reads every swap in them: the pool manager's
 *    `Swap`, the hook's `FeeAccrued` beside it, and who traded.
 *  - The treasury's own moves (claim fees, buy back, burn, refund) are signed here and sent through Montra's RPC,
 *    which posts them into the rollup's inbox. They land about 30 seconds later and only one may be on its way at a
 *    time, so each is written to a journal before it is sent: whatever happens to this server, the next one finds
 *    out how it ended before sending anything else, and nothing is ever paid twice.
 */

export const elysium = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: { name: NATIVE_SYMBOL, symbol: NATIVE_SYMBOL, decimals: 18 },
  rpcUrls: { default: { http: [MONTRA_RPC] } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

export function loadTreasury(key: string): PrivateKeyAccount {
  const k = key.startsWith("0x") ? key : `0x${key}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(k))
    throw new Error("TREASURY_KEY must be the treasury wallet's private key on Elysium: 64 hex characters, as MetaMask or Rabby export it. (A Solana key from Phantom won't work.)");
  return privateKeyToAccount(k as Hex);
}

/** The RPC's host, which is all the logs ever show of it: the URL itself may carry a key. */
export function rpcHost(url: string): string {
  let u: URL | undefined;
  try {
    u = new URL(url);
  } catch {}
  if (!u || !/^https?:$/.test(u.protocol)) throw new Error("RPC_URL must be the http(s) address of a Montra RPC on Elysium, or empty to use Montra's public one");
  return u.host;
}

/** Montra's RPC answers a call to this address (the word montra in hex) with its name; any other RPC answers nothing. */
const MONTRA_RPC_PROBE: Address = "0x00000000000000000000000000006d6f6e747261";

/** Sends go alone, never in a batch, and are never retried blindly. */
const senderFor = (url: string) => createPublicClient({ chain: elysium, transport: http(url, { timeout: 30_000, retryCount: 0 }) });

/** Whether the node answered with an error of its own, as opposed to not answering at all. */
const answeredWithError = (e: unknown) => e instanceof BaseError && !!e.walk((x) => x instanceof RpcRequestError || (x instanceof HttpRequestError && !!x.status));

const lower = (a: string) => a.toLowerCase();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const abs = (x: bigint) => (x < 0n ? -x : x);
const hex32 = () => `0x${randomBytes(32).toString("hex")}` as Hex;

/** HYPE the treasury keeps back for gas when it spends HYPE-paired reserves. */
const GAS_FLOAT = 20_000_000_000_000_000n; // 0.02
/**
 * Blocks per log query: Montra's RPC allows 100,000 when the query names a contract and an indexed topic. Another
 * node may allow fewer, so a range it refuses is asked again in halves, down to SPAN_MIN.
 */
const SPAN = 90_000n;
const SPAN_MIN = 500n;
const CURSOR = "chain:cursor";
const PENDING = "chain:pending";
const TO_BURN = "chain:toburn:";

/**
 * The journal: the one treasury transaction that may be on its way. It is one nonce's worth of intent. If the first
 * signed copy can't get through, the same intent is signed again at the same nonce, so at most one copy can ever run.
 */
type Pending = {
  kind: "claim" | "buy" | "burn" | "refund" | "approve";
  coin: string;
  wallet?: string;
  amount?: string;
  nonce: number;
  /** When it was first sent, and last sent again. Unix seconds. */
  at: number;
  sentAt: number;
  to: Address;
  data?: Hex;
  value: string;
  gas: string;
  /** Every signed copy's hash, and the latest copy's bytes (sending the same bytes again is harmless). */
  hashes: Hex[];
  raw: Hex;
};

type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };

/** A treasury transaction that can't run as it stands: it would revert, or Montra's RPC refused it for what it is. */
class Unsendable extends Error {}

/** The pool's price in whole quote units per whole coin, from Uniswap's sqrtPriceX96 (raw currency1 per raw currency0). */
function priceFromSqrtX96(sqrtPriceX96: bigint, quoteIs0: boolean, quoteDecimals: number) {
  const s = Number(sqrtPriceX96) / 2 ** 96;
  const p = s * s;
  return (quoteIs0 ? 1 / p : p) * 10 ** (COIN_DECIMALS - quoteDecimals);
}

const REFUSALS: Record<string, string> = {
  TooLittleReceived: "The price moved past your slippage. Try again, or allow a little more.",
  FirstBuySlippage: "The price moved past your slippage. Try again, or allow a little more.",
  PastOpening: "That sale would take the price under the coin's opening price. Try a smaller amount.",
  PartialFillRejected: "The pool can't fill that size. Try a smaller amount.",
  Expired: "That took too long to reach Elysium. Try again.",
  LaunchesPaused: "Montra has paused new launches for now. Try again later.",
  ConfigDisabled: "Montra has switched this pair off for new launches. Pick another pair.",
  InvalidConfigId: "Montra has switched this pair off for new launches. Pick another pair.",
  QuoteNotEnabled: "Montra has switched this pair off for new launches. Pick another pair.",
  EmptyString: "Give your coin a name and a ticker.",
};

/** What a failed read or simulation means, in words for the person trading. */
function explain(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) {
      let name = r.data?.errorName ?? "";
      let args = (r.data?.args ?? []) as readonly unknown[];
      for (let i = 0; i < 3 && (name === "UnexpectedRevert" || name === "WrappedError"); i++) {
        try {
          const inner = decodeErrorResult({ abi: errorsAbi, data: (name === "UnexpectedRevert" ? args[0] : args[2]) as Hex });
          name = inner.errorName;
          args = (inner.args ?? []) as readonly unknown[];
        } catch {
          break;
        }
      }
      if (REFUSALS[name]) return REFUSALS[name]!;
      if (name) return `Montra refused this (${name}).`;
    }
    const text = `${e.shortMessage} ${e.details ?? ""}`;
    if (/insufficient (funds|balance)|exceeds (the )?balance/i.test(text)) return `Not enough ${NATIVE_SYMBOL} in your wallet for this and its gas.`;
    return e.shortMessage.split("\n")[0]!.slice(0, 160);
  }
  return (e as Error).message.split("\n")[0]!.slice(0, 160);
}

/**
 * Why Montra's RPC refused a send (`data.montra`), and for how long it asked the sender to wait. `answered` is false
 * when no answer came back at all (a timeout, a dropped connection): the send may have been taken all the same.
 */
function refusal(e: unknown): { code: string; text: string; retryAfter?: number; answered: boolean } {
  let data: { montra?: string; retryAfter?: number } | undefined;
  let text = (e as Error).message;
  const answered = e instanceof BaseError && !!e.walk((x) => x instanceof RpcRequestError);
  if (e instanceof BaseError) {
    const hit = e.walk((x) => typeof (x as { data?: unknown }).data === "object" && !!(x as { data?: { montra?: string } }).data?.montra) as { data?: typeof data } | null;
    data = hit?.data;
    text = e.details || e.shortMessage;
  }
  const code = String(data?.montra ?? "");
  const temporary = ["limit", "budget", "paused", "busy", "nodes", "barred", "not-posted"].includes(code);
  return { code, text: `${code ? `${code}: ` : ""}${text}`.split("\n")[0]!.slice(0, 200), retryAfter: temporary ? Number(data?.retryAfter) || 30 : undefined, answered };
}

export class ChainEngine implements Engine {
  readonly demo = false;
  readonly treasury: string;
  /** Reads. Calls made together travel as one request (Montra's RPC takes 50 a batch). */
  private pub = createPublicClient({ chain: elysium, transport: http(config.rpcUrl, { timeout: 20_000, retryCount: 2, batch: { batchSize: 25, wait: 8 } }) });
  /** The treasury's sends: RPC_URL when it is a Montra RPC, else Montra's public one (decided in `start`). */
  private sender = senderFor(config.rpcUrl);
  private span = SPAN;
  private at = { factory: "" as Address, router: "" as Address, lens: "" as Address, poolManager: "" as Address };
  private hooks = new Set<string>();
  /** Montra's and Uniswap's own contracts: never the trader, whatever a transfer says. */
  private contracts = new Set<string>();
  private keys = new Map<string, PoolKey>();
  private times = new Map<bigint, number>();
  private balanceCache = new Map<string, { at: number; v: Balances }>();
  private queue: Promise<unknown> = Promise.resolve();
  private syncing: Promise<void> | null = null;
  private pausedUntil = 0;
  private resting = new Map<string, number>();
  private upkeeps = 0;
  /** How long a send waits for its receipt, how often it looks, and after how many seconds a silent one is posted again. */
  private patience = { land: 150_000, poll: 2_000, resend: 180 };
  private noted = new Map<string, number>();

  constructor(private account: PrivateKeyAccount) {
    this.treasury = lower(account.address);
  }

  private get me() {
    return this.account.address;
  }

  /** Logs a standing condition at most once every ten minutes. */
  private note(id: string, message: string) {
    if (Date.now() - (this.noted.get(id) ?? 0) < 600_000) return;
    this.noted.set(id, Date.now());
    log(message);
  }

  async start() {
    const host = rpcHost(config.rpcUrl);
    const own = config.rpcUrl !== MONTRA_RPC;
    const chainId = await this.pub.getChainId().catch((e) => {
      throw new Error(`${own ? "RPC_URL" : "The RPC"} (${host}) didn't answer as an Elysium RPC: ${e instanceof BaseError ? e.shortMessage : String(e)}`);
    });
    if (chainId !== CHAIN_ID) throw new Error(`${own ? "RPC_URL" : "The RPC"} (${host}) answered for chain ${chainId}, not Elysium (${CHAIN_ID})`);
    if (own) {
      // Only a Montra RPC carries sends into the rollup's inbox. Any other Elysium node is read from, and the
      // treasury's transactions still go through Montra's public RPC.
      const name = await this.pub.call({ to: MONTRA_RPC_PROBE }).then((r) => r.data, () => undefined);
      const montra = !!name && name !== "0x";
      if (!montra) this.sender = senderFor(MONTRA_RPC);
      log(
        montra
          ? `elysium: reading and sending through ${host} (RPC_URL)`
          : `elysium: reading through ${host} (RPC_URL). It doesn't say it is a Montra RPC, so the treasury's transactions go through Montra's public RPC`,
      );
    }
    await this.readAddresses();
    setSystemWallets([this.treasury]);
    if (!kvGet(CURSOR)) kvSet(CURSOR, config.startBlock ? BigInt(config.startBlock) - 1n : await this.pub.getBlockNumber());
    const hype = await this.pub.getBalance({ address: this.me });
    log(`elysium: treasury ${this.treasury} holds ${formatEther(hype)} ${NATIVE_SYMBOL}`);
    if (hype < GAS_FLOAT) log(`elysium: the treasury needs a little ${NATIVE_SYMBOL} on Elysium for gas (0.1 is plenty) before it can claim fees, buy back or refund`);
  }

  /** Every address but the registry's is read from the registry by name, as Montra asks. */
  private async readAddresses() {
    const get = (k: string) => this.pub.readContract({ address: MONTRA_REGISTRY, abi: registryAbi, functionName: "get", args: [stringToHex(k, { size: 32 })] });
    const [factory, router, lens, poolManager, universalRouter, permit2, hooks] = await Promise.all([
      get("factory"),
      get("router"),
      get("lens"),
      get("poolManager"),
      get("universalRouter"),
      get("permit2"),
      this.pub.readContract({ address: MONTRA_REGISTRY, abi: registryAbi, functionName: "hooks" }),
    ]);
    this.at = { factory, router, lens, poolManager };
    this.hooks = new Set(hooks.map(lower));
    this.contracts = new Set([factory, router, lens, poolManager, universalRouter, permit2, ...hooks, NATIVE].map(lower));
  }

  jobs(): Job[] {
    return [
      { name: "indexer", ms: 4_000, run: () => this.sync() },
      { name: "treasury upkeep", ms: 60_000, run: () => this.upkeep() },
    ];
  }

  // ---------------------------------------------------------------- reads for the site

  async balances(owner: string, tokens: string[]): Promise<Balances> {
    const list = [...new Set(tokens.map(lower).filter((t) => isAddress(t) && t !== NATIVE))].slice(0, 40);
    const id = `${owner}|${list.join(",")}`;
    const hit = this.balanceCache.get(id);
    if (hit && Date.now() - hit.at < 4_000) return hit.v;
    const [native, held] = await Promise.all([
      this.pub.getBalance({ address: owner as Address }),
      list.length
        ? this.pub.multicall({ contracts: list.map((t) => ({ address: t as Address, abi: tokenAbi, functionName: "balanceOf" as const, args: [owner as Address] as const })) })
        : Promise.resolve([]),
    ]);
    const v: Balances = { native: native.toString(), tokens: {} };
    list.forEach((t, i) => {
      const r = held[i];
      if (r?.status === "success") v.tokens[t] = (r.result as bigint).toString();
    });
    if (this.balanceCache.size > 2_000) this.balanceCache.clear();
    this.balanceCache.set(id, { at: Date.now(), v });
    return v;
  }

  /** A pool's key: the two currencies in address order, the dynamic-fee flag, the tick spacing and the hook. It never changes. */
  private async key(c: CoinRow): Promise<PoolKey> {
    let k = this.keys.get(c.pool);
    if (!k) {
      k = await this.pub.readContract({ address: c.hook as Address, abi: hookAbi, functionName: "poolKey", args: [c.pool as Hex] });
      this.keys.set(c.pool, k);
    }
    return k;
  }

  /** A buy spends the quote asset, so it swaps from the quote's side of the pool; a sell is the opposite. */
  private direction = (c: CoinRow, side: SwapSide) => (side === "buy" ? !!c.quote_is0 : !c.quote_is0);

  async swapQuote(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Promise<SwapQuote> {
    if (amount <= 0n || amount >= 2n ** 128n) throw new UserError("Enter an amount.");
    let out: bigint;
    try {
      // the router runs the swap inside the pool manager and undoes it: the answer is exactly what the trade pays out
      out = (await this.pub.simulateContract({ address: this.at.router, abi: routerAbi, functionName: "quoteExactIn", args: [await this.key(c), this.direction(c, side), amount] })).result;
    } catch (e) {
      throw new UserError(explain(e));
    }
    if (out <= 0n) throw new UserError("That amount is too small to trade.");
    const fee = side === "buy" ? (amount * BigInt(TAX_BPS)) / 10_000n : (out * BigInt(TAX_BPS)) / BigInt(10_000 - TAX_BPS);
    // the price's move, from the pool's own line (the trade's amounts come from the chain, above)
    const qDec = quoteRow(c.quote)?.decimals ?? 18;
    const state = { sqrtPrice: c.sqrt_price, liquidity: c.liquidity, sqrtStart: c.sqrt_start };
    const next = side === "buy" ? curveBuy(state, toUi(amount - fee, qDec)).next : curveSell(state, toUi(amount, COIN_DECIMALS)).next;
    const before = priceOf(c.sqrt_price);
    return {
      side,
      amountIn: amount.toString(),
      amountOut: out.toString(),
      minOut: ((out * BigInt(10_000 - Math.min(slippageBps, 10_000))) / 10_000n).toString(),
      fee: fee.toString(),
      feeBps: TAX_BPS,
      priceImpact: before > 0 ? Math.abs(priceOf(next) - before) / before : 0,
    };
  }

  private approval(token: string, spender: Address, amount: bigint, symbol: string): Call {
    return { to: token, data: encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [spender, amount] }), value: "0", label: `Approve ${symbol}` };
  }

  async swap(c: CoinRow, req: SwapRequest): Promise<SwapResponse> {
    const amount = big(req.amount);
    const wallet = req.wallet as Address;
    const quote = await this.swapQuote(c, req.side, amount, req.slippageBps);
    const input = req.side === "buy" ? c.quote : c.mint;
    const symbol = req.side === "buy" ? (quoteRow(c.quote)?.symbol ?? "") : `$${c.symbol}`;
    const calls: Call[] = [];
    let have: bigint;
    if (input === NATIVE) have = await this.pub.getBalance({ address: wallet });
    else {
      const token = { address: input as Address, abi: tokenAbi } as const;
      const [balance, allowance] = await this.pub.multicall({
        allowFailure: false,
        contracts: [
          { ...token, functionName: "balanceOf", args: [wallet] },
          { ...token, functionName: "allowance", args: [wallet, this.at.router] },
        ],
      });
      have = balance;
      // approved once per token for Montra's router, so later trades are a single transaction
      if (allowance < amount) calls.push(this.approval(input, this.at.router, maxUint256, symbol));
    }
    if (have < amount) throw new UserError(`Not enough ${symbol}.`);
    calls.push({
      to: this.at.router,
      data: encodeFunctionData({
        abi: routerAbi,
        functionName: "swapExactIn",
        // a send waits in the rollup's inbox for about 30 seconds, sometimes minutes: the minimum out is what protects it
        args: [{ key: await this.key(c), zeroForOne: this.direction(c, req.side), amountIn: amount, minAmountOut: BigInt(quote.minOut), recipient: wallet, deadline: BigInt(Math.floor(Date.now() / 1000) + 900) }],
      }),
      value: input === NATIVE ? amount.toString() : "0",
      label: req.side === "buy" ? `Buy $${c.symbol}` : `Sell $${c.symbol}`,
    });
    return { calls, demo: false, quote };
  }

  // ---------------------------------------------------------------- launch

  async launch(req: LaunchRequest, metadataUri: (mint: string) => Promise<string>): Promise<LaunchResponse> {
    const q = quoteRow(req.quote);
    if (!q || !q.available) throw new UserError("That pair isn't available right now. Pick another.");
    const wallet = req.wallet as Address;
    const firstBuy = big(req.initialBuy);
    const configId = BigInt(q.config_id);
    const salt = hex32();
    const factory = { address: this.at.factory, abi: factoryAbi } as const;
    const [row, launchFee, enabled, token] = await this.pub.multicall({
      allowFailure: false,
      contracts: [
        { ...factory, functionName: "getConfig", args: [configId] },
        { ...factory, functionName: "launchFee" },
        { ...factory, functionName: "launchEnabled" },
        // the coin's address is fixed by the launcher's wallet and the salt, before anything is sent
        { ...factory, functionName: "predictTokenAddress", args: [wallet, salt, configId] },
      ],
    });
    if (!enabled) throw new UserError(REFUSALS.LaunchesPaused!);
    if (!row.enabled || row.totalFeePips !== TAX_BPS * 100 || row.earlyBuyFeeWindow !== 0 || lower(row.quote) !== q.mint) {
      void refreshPrices().catch(() => undefined);
      throw new UserError("Montra changed this pair's launch settings a moment ago. Try again in a minute.");
    }
    const mint = lower(token);
    const params = {
      name: req.name,
      symbol: req.symbol,
      metadataURI: await metadataUri(mint),
      profile: { logo: req.image, description: req.description, socials: { telegram: req.telegram ?? "", twitter: req.twitter ?? "", discord: "", website: req.website ?? "", extra: "" } },
      configId,
      supply: 0n,
      salt,
      // the pool's creator share pays the treasury, which splits it between the Equalizer and Insurance
      feeRecipients: [this.me],
      feeShares: [10_000],
      firstBuyAmount: firstBuy,
      // the first buy runs inside the launch, before anyone else can trade, so it has no price to slip against
      firstBuyMinOut: 0n,
      permit: { deadline: 0n, v: 0, r: zeroHash, s: zeroHash },
    };
    const calls: Call[] = [];
    let simulate = true;
    if (!q.native && firstBuy > 0n) {
      const asset = { address: q.mint as Address, abi: tokenAbi } as const;
      const [balance, allowance] = await this.pub.multicall({
        allowFailure: false,
        contracts: [
          { ...asset, functionName: "balanceOf", args: [wallet] },
          { ...asset, functionName: "allowance", args: [wallet, this.at.factory] },
        ],
      });
      if (balance < firstBuy) throw new UserError(`Not enough ${q.symbol} for that first buy.`);
      if (allowance < firstBuy) {
        calls.push(this.approval(q.mint, this.at.factory, firstBuy, q.symbol));
        simulate = false; // it can't run until the approval has landed
      }
    }
    const value = launchFee + (q.native ? firstBuy : 0n);
    if (simulate) {
      try {
        await this.pub.simulateContract({ ...factory, functionName: "launch", args: [params], account: wallet, value });
      } catch (e) {
        throw new UserError(explain(e));
      }
    }
    calls.push({ to: this.at.factory, data: encodeFunctionData({ abi: factoryAbi, functionName: "launch", args: [params] }), value: value.toString(), label: `Launch $${req.symbol}` });
    return { calls, demo: false, mint };
  }

  // ---------------------------------------------------------------- indexer

  /** Reads everything up to the chain's head, in order. Calls made while one is running share it. */
  sync(): Promise<void> {
    return (this.syncing ??= this.syncOnce().finally(() => (this.syncing = null)));
  }

  private async syncOnce() {
    const head = await this.pub.getBlockNumber();
    let from = big(kvGet(CURSOR)) + 1n;
    while (from <= head) {
      const to = head < from + this.span - 1n ? head : from + this.span - 1n;
      try {
        await this.scan(from, to);
      } catch (e) {
        // a range this node won't answer for: ask for half as many blocks (reading a range twice changes nothing)
        const blocks = to - from + 1n;
        if (blocks <= SPAN_MIN || !answeredWithError(e)) throw e;
        this.span = blocks / 2n;
        continue;
      }
      kvSet(CURSOR, to);
      from = to + 1n;
    }
  }

  private async scan(from: bigint, to: bigint) {
    // 1. new pools whose fees pay the treasury
    const registered = getAbiItem({ abi: hookAbi, name: "PoolRegistered" });
    const launches = new Set<Hex>();
    for (const hook of this.hooks) {
      const logs = await this.pub.getLogs({ address: hook as Address, event: registered, args: { recipient: this.me }, fromBlock: from, toBlock: to });
      for (const l of logs) launches.add(l.transactionHash);
    }
    for (const receipt of await this.receipts([...launches])) await this.indexLaunch(receipt);

    // 2. every swap in an Equalize pool, as whole transactions in the order they ran
    const pools = all<{ pool: string }>("SELECT pool FROM coin").map((r) => r.pool as Hex);
    const swap = getAbiItem({ abi: poolManagerAbi, name: "Swap" });
    const seen = new Map<Hex, { block: bigint; index: number }>();
    for (let i = 0; i < pools.length; i += 100) {
      const logs = await this.pub.getLogs({ address: this.at.poolManager, event: swap, args: { id: pools.slice(i, i + 100) }, fromBlock: from, toBlock: to });
      for (const l of logs) if (!seen.has(l.transactionHash)) seen.set(l.transactionHash, { block: l.blockNumber, index: l.transactionIndex });
    }
    const ordered = [...seen].sort((a, b) => (a[1].block === b[1].block ? a[1].index - b[1].index : a[1].block < b[1].block ? -1 : 1));
    for (let i = 0; i < ordered.length; i += 20) {
      const receipts = await this.receipts(ordered.slice(i, i + 20).map(([hash]) => hash));
      for (const receipt of receipts) await this.indexTx(receipt);
    }
  }

  /** Receipts and their blocks' times, read together. */
  private async receipts(hashes: Hex[]) {
    const receipts = await Promise.all(hashes.map((hash) => this.pub.getTransactionReceipt({ hash })));
    await Promise.all([...new Set(receipts.map((r) => r.blockNumber))].map((b) => this.blockTime(b)));
    return receipts;
  }

  private async blockTime(block: bigint) {
    let t = this.times.get(block);
    if (t === undefined) {
      t = Number((await this.pub.getBlock({ blockNumber: block })).timestamp);
      if (this.times.size > 500) this.times.clear();
      this.times.set(block, t);
    }
    return t;
  }

  /** A pair Montra listed after this server last read its list. */
  private async knownQuote(mint: string) {
    let q = quoteRow(mint);
    if (q) return q;
    await refreshPrices().catch(() => undefined);
    q = quoteRow(mint);
    if (q) return q;
    const asset = { address: mint as Address, abi: tokenAbi } as const;
    const [symbol, decimals] = await this.pub.multicall({ allowFailure: false, contracts: [{ ...asset, functionName: "symbol" }, { ...asset, functionName: "decimals" }] });
    run("INSERT OR IGNORE INTO quote (mint, symbol, name, decimals, available, sort) VALUES (?, ?, ?, ?, 0, 1000)", mint, symbol.slice(0, 16), symbol.slice(0, 16), decimals);
    return quoteRow(mint)!;
  }

  /** A launch whose pool pays the treasury: a new Equalize coin. Everything about it is in the launch's own events. */
  private async indexLaunch(receipt: TransactionReceipt) {
    if (receipt.status !== "success") return;
    const pools = parseEventLogs({ abi: hookAbi, eventName: "PoolRegistered", logs: receipt.logs }).filter((l) => this.hooks.has(lower(l.address)));
    const launched = parseEventLogs({ abi: factoryAbi, eventName: "TokenLaunched", logs: receipt.logs }).filter((l) => lower(l.address) === lower(this.at.factory));
    for (const l of launched) {
      const pool = pools.find((p) => p.args.poolId === l.args.poolId);
      const mint = lower(l.args.token);
      if (!pool || lower(pool.args.recipient) !== this.treasury || getCoin(mint)) continue;
      const terms = pool.args.registration;
      // someone can name the treasury on a launch made elsewhere; only a plain 3% pool is an Equalize coin
      if (terms.totalFeePips !== TAX_BPS * 100 || terms.earlyBuyFeeWindow !== 0 || terms.liquiditySealed) {
        log(`elysium: ignoring ${mint}, launched outside Equalize's terms (fee ${terms.totalFeePips / 10_000}%)`);
        continue;
      }
      const q = await this.knownQuote(lower(l.args.quote));
      const token = { address: l.args.token, abi: tokenAbi } as const;
      const [name, symbol, info, uri] = await this.pub.multicall({
        allowFailure: false,
        contracts: [{ ...token, functionName: "name" }, { ...token, functionName: "symbol" }, { ...token, functionName: "getTokenInfo" }, { ...token, functionName: "metaURI" }],
      });
      const [, logo, description, socials] = info;
      // the seed: the whole supply as one position from the opening price up, in whole units
      const tick = l.args.startTick;
      const opening = 1.0001 ** (l.args.quoteIsCurrency0 ? -tick : tick) * 10 ** (COIN_DECIMALS - q.decimals);
      const sqrtStart = Math.sqrt(opening);
      const sqrtGrad = sqrtStart * 1.0001 ** (terms.graduationTicks / 2);
      const liquidity = toUi(l.args.supply, COIN_DECIMALS) * sqrtStart;
      const link = (s: string) => (/^https?:\/\//i.test(s.trim()) ? s.trim().slice(0, 200) : "");
      recordLaunch({
        mint,
        pool: l.args.poolId,
        config: l.args.configId.toString(),
        quote: q.mint,
        name: name || symbol || "Unnamed",
        symbol: (symbol || "?").toUpperCase(),
        image: mediaUrl(logo),
        description,
        website: link(socials.website),
        twitter: link(socials.twitter),
        telegram: link(socials.telegram),
        uri,
        creator: lower(l.args.creator),
        createdAt: await this.blockTime(receipt.blockNumber),
        sqrtStart,
        sqrtGrad,
        liquidity,
        threshold: toRaw(liquidity * (sqrtGrad - sqrtStart), q.decimals),
        supply: l.args.supply,
        hook: lower(pool.address),
        quoteIs0: l.args.quoteIsCurrency0,
      });
      // a pool with no line is graduated from birth
      if (terms.graduationTicks === 0) markGraduated(mint, now());
      log(`elysium: indexed $${symbol} (${mint}) paired with ${q.symbol}`);
    }
  }

  /** Who a swap's coins went to (a buy) or came from (a sale): the coin's own transfers name the wallet where `Swap` names only a router. */
  private holder(transfers: { args: { from: Address; to: Address } }[], isBuy: boolean): string | null {
    const pm = lower(this.at.poolManager);
    let at = pm;
    for (const t of isBuy ? transfers : [...transfers].reverse()) {
      if (isBuy && lower(t.args.from) === at) at = lower(t.args.to);
      else if (!isBuy && lower(t.args.to) === at) at = lower(t.args.from);
    }
    return at === pm || this.contracts.has(at) ? null : at;
  }

  /**
   * Every swap of an Equalize coin in one transaction. A v4 `Swap` shows the pool's side; the hook's fee is outside
   * it, in `FeeAccrued`, once per swap. So a buyer paid the Swap's quote amount plus the fee, and a seller received
   * it less the fee; the coin amounts are exact either way.
   */
  private async indexTx(receipt: TransactionReceipt) {
    if (receipt.status !== "success") return;
    const hash = receipt.transactionHash;
    const from = (address: string) => (l: { address: Address }) => lower(l.address) === lower(address);
    const swaps = parseEventLogs({ abi: poolManagerAbi, eventName: "Swap", logs: receipt.logs }).filter(from(this.at.poolManager));
    if (!swaps.length) return;
    const fees = parseEventLogs({ abi: hookAbi, eventName: "FeeAccrued", logs: receipt.logs }).filter((l) => this.hooks.has(lower(l.address)));
    const routed = parseEventLogs({ abi: routerAbi, eventName: "Swapped", logs: receipt.logs }).filter(from(this.at.router));
    const launched = parseEventLogs({ abi: factoryAbi, eventName: "TokenLaunched", logs: receipt.logs }).filter(from(this.at.factory));
    const graduated = parseEventLogs({ abi: hookAbi, eventName: "Graduated", logs: receipt.logs }).filter((l) => this.hooks.has(lower(l.address)));
    const transfers = parseEventLogs({ abi: tokenAbi, eventName: "Transfer", logs: receipt.logs });
    const ts = await this.blockTime(receipt.blockNumber);
    const paired = new Set<number>();

    for (const s of swaps) {
      const c = coinByPool(s.args.id);
      if (!c) continue;
      const qDec = quoteRow(c.quote)?.decimals ?? 18;
      const quoteDelta = c.quote_is0 ? s.args.amount0 : s.args.amount1;
      const coinDelta = c.quote_is0 ? s.args.amount1 : s.args.amount0;
      if (quoteDelta === 0n || coinDelta === 0n) continue;
      // amounts are signed as the swapper sees them: negative paid into the pool
      const isBuy = quoteDelta < 0n;
      const zeroForOne = s.args.amount0 < 0n;
      const accrued = fees.find((f) => !paired.has(f.logIndex) && f.args.poolId === s.args.id && f.args.zeroForOne === zeroForOne);
      if (accrued) paired.add(accrued.logIndex);
      const fee = accrued?.args.fee ?? 0n;
      const montra = accrued?.args.protocolPart ?? 0n;

      // the trader: the creator on a launch's first buy, the router's caller through Montra's router, else the coin's transfer
      let wallet: string;
      const launch = launched.find((l) => l.args.poolId === s.args.id);
      const viaRouter = routed.find((r) => !paired.has(r.logIndex) && r.args.poolId === s.args.id && r.args.zeroForOne === zeroForOne);
      if (launch) wallet = lower(launch.args.creator);
      else if (viaRouter) {
        paired.add(viaRouter.logIndex);
        wallet = lower(viaRouter.args.sender);
      } else wallet = this.holder(transfers.filter(from(c.mint)), isBuy) ?? lower(receipt.from);

      const price = priceFromSqrtX96(s.args.sqrtPriceX96, !!c.quote_is0, qDec);
      const sqrtPrice = Math.sqrt(price);
      recordTrade({
        id: `${hash}:${s.logIndex}`,
        coin: c.mint,
        wallet,
        isBuy,
        quoteAmount: isBuy ? abs(quoteDelta) + fee : quoteDelta,
        tokenAmount: abs(coinDelta),
        fee,
        claimable: fee > montra ? fee - montra : 0n,
        price,
        sqrtPrice,
        quoteReserve: toRaw(collected({ sqrtPrice, liquidity: c.liquidity, sqrtStart: c.sqrt_start }), qDec),
        ts,
        tx: hash,
      });
    }
    for (const g of graduated) {
      const c = coinByPool(g.args.poolId);
      if (c) markGraduated(c.mint, ts);
    }
  }

  async ingest(hash: string) {
    const receipt = await this.pub.getTransactionReceipt({ hash: hash as Hex }).catch(() => null);
    if (!receipt) return;
    // catch the indexer up to that block, so everything is read in order
    for (let i = 0; i < 3 && big(kvGet(CURSOR)) < receipt.blockNumber; i++) await this.sync();
  }

  // ---------------------------------------------------------------- treasury: sending

  /** One treasury transaction at a time, in the order asked for. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private journal(): Pending | null {
    const raw = kvGet(PENDING);
    return raw ? (JSON.parse(raw) as Pending) : null;
  }

  /** The receipt of whichever signed copy ran, if one has. */
  private async receiptOf(p: Pending): Promise<TransactionReceipt | null> {
    const found = await Promise.all(p.hashes.map((hash) => this.pub.getTransactionReceipt({ hash }).catch(() => null)));
    return found.find((r) => r) ?? null;
  }

  private async landed(p: Pending, ms: number): Promise<TransactionReceipt | null> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const receipt = await this.receiptOf(p);
      if (receipt) return receipt;
      // handing over for an update: the next server reads the journal and follows it from there
      if (lease.state === "stopping") return null;
      await sleep(this.patience.poll);
    }
    return null;
  }

  /** Signs the journal's intent at its nonce and posts it. Throws Busy when the RPC says to wait, Error when it can never run. */
  private async post(p: Pending, sign: boolean): Promise<void> {
    if (sign) {
      // a fee cap of twice the base fee leaves room for the seconds in the inbox; only the base fee is charged
      const gasPrice = await this.pub.getGasPrice();
      p.raw = await this.account.signTransaction({ chainId: CHAIN_ID, type: "eip1559", nonce: p.nonce, to: p.to, data: p.data, value: big(p.value), gas: big(p.gas), maxFeePerGas: gasPrice * 2n, maxPriorityFeePerGas: 0n });
      p.hashes.push(keccak256(p.raw));
    }
    p.sentAt = Math.floor(Date.now() / 1000);
    // written before it is sent: whatever happens next, this server or the one after it knows to look for it
    kvSet(PENDING, JSON.stringify(p));
    try {
      await this.sender.sendRawTransaction({ serializedTransaction: p.raw });
    } catch (e) {
      const r = refusal(e);
      const first = sign && p.hashes.length === 1;
      // no answer: it may have been taken. It stays in the journal and is looked for before anything else is sent
      if (!r.answered) throw new Busy(`couldn't confirm the treasury's ${p.kind} was sent (${r.text}); checking before sending anything else`);
      // already on its way: exactly what a second send of the same bytes should hear
      if (r.code === "nonce-pending" || r.code === "in-flight" || /already known|already imported/i.test(r.text)) return;
      // a second send that hears its nonce is used: the first one ran. The journal stays until its receipt is read
      if (!first && (r.code === "nonce-low" || /nonce too low/i.test(r.text))) return;
      // the base fee moved past its cap: the same intent, signed again at the same nonce
      if (r.code === "fee-low" && !sign) return this.post(p, true);
      // a first post that was refused never left; "not-posted" is the one refusal that may still land
      if (first && r.code !== "not-posted") kvDel(PENDING);
      if (r.retryAfter) {
        this.pausedUntil = Date.now() + r.retryAfter * 1000;
        throw new Busy(`the treasury's ${p.kind} is waiting on Montra's RPC (${r.text})`);
      }
      throw new Unsendable(`Montra's RPC won't take it (${r.text})`);
    }
  }

  /**
   * Finds out how the transaction in the journal ended before anything else is sent. A landed one is written to the
   * ledger here (the ledger takes each transaction once). One still on its way keeps the treasury waiting, and is
   * posted again every few minutes in case the first post was lost: the same bytes can only ever run once.
   */
  private async settle(): Promise<boolean> {
    const p = this.journal();
    if (!p) return false;
    let receipt = await this.receiptOf(p);
    if (!receipt) {
      const age = Math.floor(Date.now() / 1000) - p.at;
      const nonce = await this.pub.getTransactionCount({ address: this.me, blockTag: "latest" });
      if (nonce > p.nonce) {
        // its nonce is used, so it ran: the receipt is a moment behind
        receipt = await this.landed(p, Math.min(10_000, this.patience.land));
        if (!receipt && age < 1_200) throw new Busy(`waiting for the receipt of the treasury's ${p.kind} ${p.hashes.at(-1)}`);
        if (!receipt) log(`elysium: nonce ${p.nonce} was used by a transaction this server didn't send; dropping its ${p.kind}. Is the treasury key in use elsewhere?`);
      } else {
        if (Math.floor(Date.now() / 1000) - p.sentAt >= this.patience.resend) {
          try {
            await this.post(p, false);
          } catch (e) {
            if (e instanceof Busy) throw e;
            // it can no longer run as it was signed (a deadline passed, the balance moved): forget it; the keeper asks again if it still should
            log(`elysium: dropping the treasury's ${p.kind} after ${age}s: ${(e as Error).message}`);
            kvDel(PENDING);
            return true;
          }
        }
        throw new Busy(`waiting for the treasury's ${p.kind} ${p.hashes.at(-1)} to land (${age}s so far)`);
      }
    }
    if (receipt) this.outcome(p, receipt);
    kvDel(PENDING);
    return true;
  }

  /** Writes a landed treasury transaction to the ledger, from its own events. */
  private outcome(p: Pending, receipt: TransactionReceipt) {
    if (receipt.status !== "success") return;
    const c = getCoin(p.coin);
    if (!c) return;
    if (p.kind === "claim") {
      const paid = parseEventLogs({ abi: hookAbi, eventName: "CreatorFeesClaimed", logs: receipt.logs }).find((l) => l.args.poolId === c.pool);
      if (paid) recordFeeClaim(c.mint, paid.args.amount, now(), receipt.transactionHash);
    } else if (p.kind === "buy") {
      const swapped = parseEventLogs({ abi: routerAbi, eventName: "Swapped", logs: receipt.logs }).find((l) => l.args.poolId === c.pool);
      if (swapped) recordBurn(c.mint, swapped.args.amountIn, swapped.args.amountOut, now(), receipt.transactionHash);
      // the coins sit in the treasury until the burn lands
      kvSet(TO_BURN + c.mint, 1);
    } else if (p.kind === "refund" && p.wallet && p.amount) recordPayout(c.mint, p.wallet, big(p.amount), now(), receipt.transactionHash);
  }

  private send(meta: Pick<Pending, "kind" | "coin" | "wallet" | "amount">, tx: { to: Address; data?: Hex; value?: bigint; gasCap?: bigint }): Promise<TransactionReceipt> {
    return this.exclusive(async () => {
      // an earlier transaction was still in the journal: whatever the keeper is asking for now was worked out before
      // that one counted (the same refund, say), so this tick ends and the next one plans again from the ledger
      if (await this.settle()) throw new Busy("an earlier treasury transaction has just been settled; planning again");
      const wait = this.pausedUntil - Date.now();
      if (wait > 0) throw new Busy(`Montra's RPC asked the treasury to wait another ${Math.ceil(wait / 1000)}s`);
      const [nonce, estimate] = await Promise.all([
        this.pub.getTransactionCount({ address: this.me, blockTag: "latest" }),
        // running it first means a transaction that would revert is never sent
        this.pub.estimateGas({ account: this.me, to: tx.to, data: tx.data, value: tx.value }).catch((e) => {
          const wouldFail = e instanceof BaseError && !!e.walk((x) => x instanceof ExecutionRevertedError || x instanceof ContractFunctionRevertedError || x instanceof InsufficientFundsError);
          throw wouldFail ? new Unsendable(explain(e)) : new Busy(`can't reach Elysium (${explain(e)})`);
        }),
      ]);
      let gas = (estimate * 13n) / 10n;
      if (tx.gasCap && gas > tx.gasCap) {
        if (estimate > tx.gasCap) throw new Unsendable("it needs more gas than a plain transfer may use");
        gas = tx.gasCap;
      }
      const t = Math.floor(Date.now() / 1000);
      const p: Pending = { ...meta, nonce, at: t, sentAt: t, to: tx.to, data: tx.data, value: (tx.value ?? 0n).toString(), gas: gas.toString(), hashes: [], raw: "0x" };
      await this.post(p, true);
      const receipt = await this.landed(p, this.patience.land);
      if (!receipt) throw new Busy(`the treasury's ${p.kind} ${p.hashes.at(-1)} hasn't landed yet`);
      this.outcome(p, receipt);
      kvDel(PENDING);
      if (receipt.status !== "success") throw new Unsendable(`${receipt.transactionHash} reverted`);
      return receipt;
    });
  }

  /** A move that failed rests for ten minutes, so a coin that can't be claimed or bought isn't retried every few seconds. */
  private async attempt<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (Date.now() < (this.resting.get(id) ?? 0)) throw new Resting();
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof Busy)) this.resting.set(id, Date.now() + 600_000);
      throw e;
    }
  }

  private held(token: string) {
    return this.pub.readContract({ address: token as Address, abi: tokenAbi, functionName: "balanceOf", args: [this.me] });
  }

  /** What the treasury can spend of a pair: all of an ERC-20, or its HYPE less a little kept for gas. */
  private async spendable(quote: string) {
    if (quote !== NATIVE) return this.held(quote);
    const hype = await this.pub.getBalance({ address: this.me });
    return hype > GAS_FLOAT ? hype - GAS_FLOAT : 0n;
  }

  // ---------------------------------------------------------------- treasury: the keeper's moves

  claimFees(c: CoinRow) {
    return this.attempt(`claim:${c.mint}`, async () => {
      const claimable = await this.pub.readContract({ address: this.at.lens, abi: lensAbi, functionName: "creatorClaimable", args: [c.hook as Address, c.pool as Hex] });
      if (claimable === 0n) return { amount: 0n, tx: "" };
      const receipt = await this.send({ kind: "claim", coin: c.mint }, { to: c.hook as Address, data: encodeFunctionData({ abi: hookAbi, functionName: "claim", args: [c.pool as Hex, this.me] }) });
      const paid = parseEventLogs({ abi: hookAbi, eventName: "CreatorFeesClaimed", logs: receipt.logs }).find((l) => l.args.poolId === c.pool);
      return { amount: paid?.args.amount ?? 0n, tx: receipt.transactionHash as string };
    });
  }

  /** Burns whatever the treasury holds of a coin. It never keeps what it buys back. */
  private async burnHeld(mint: string) {
    const balance = await this.held(mint);
    if (balance > 0n) await this.send({ kind: "burn", coin: mint }, { to: mint as Address, data: encodeFunctionData({ abi: tokenAbi, functionName: "burn", args: [balance] }) });
    kvDel(TO_BURN + mint);
  }

  buyAndBurn(c: CoinRow, spend: bigint, slippageBps: number) {
    return this.attempt(`buy:${c.mint}`, async () => {
      // coins from an earlier buyback whose burn didn't land go first
      await this.burnHeld(c.mint);
      const have = await this.spendable(c.quote);
      const amount = spend < have ? spend : have;
      if (amount <= 0n) return { spent: 0n, tokens: 0n, tx: "" };
      const native = c.quote === NATIVE;
      if (!native) {
        const allowance = await this.pub.readContract({ address: c.quote as Address, abi: tokenAbi, functionName: "allowance", args: [this.me, this.at.router] });
        if (allowance < amount) await this.send({ kind: "approve", coin: c.mint }, { to: c.quote as Address, data: encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [this.at.router, maxUint256] }) });
      }
      const key = await this.key(c);
      const zeroForOne = this.direction(c, "buy");
      const out = (await this.pub.simulateContract({ address: this.at.router, abi: routerAbi, functionName: "quoteExactIn", args: [key, zeroForOne, amount] })).result;
      if (out <= 0n) return { spent: 0n, tokens: 0n, tx: "" };
      const receipt = await this.send(
        { kind: "buy", coin: c.mint },
        {
          to: this.at.router,
          data: encodeFunctionData({
            abi: routerAbi,
            functionName: "swapExactIn",
            args: [{ key, zeroForOne, amountIn: amount, minAmountOut: (out * BigInt(10_000 - slippageBps)) / 10_000n, recipient: this.me, deadline: BigInt(Math.floor(Date.now() / 1000) + 1_800) }],
          }),
          value: native ? amount : 0n,
        },
      );
      const swapped = parseEventLogs({ abi: routerAbi, eventName: "Swapped", logs: receipt.logs }).find((l) => l.args.poolId === c.pool);
      // burn right away; if this one doesn't land, the upkeep job and the next buyback both try again
      await this.burnHeld(c.mint).catch((e) => log(`burn ${c.symbol}: ${(e as Error).message}; trying again shortly`));
      return { spent: swapped?.args.amountIn ?? amount, tokens: swapped?.args.amountOut ?? out, tx: receipt.transactionHash as string };
    });
  }

  /** Refunds, one transaction each: plain HYPE, or a transfer of the pair's token. */
  async payout(c: CoinRow, items: { wallet: string; amount: bigint }[]) {
    const sent: { wallet: string; amount: bigint; tx: string }[] = [];
    const symbol = quoteRow(c.quote)?.symbol ?? "";
    for (const it of items) {
      if (lease.state === "stopping") break;
      const skip = `chain:norefund:${c.mint}:${it.wallet}`;
      if (now() - Number(kvGet(skip) ?? 0) < 86_400) continue;
      try {
        if ((await this.spendable(c.quote)) < it.amount) {
          this.note(`short:${c.mint}`, `insure ${c.symbol}: the treasury holds less ${symbol} than this coin's insurance pool should; refunds wait until it is topped up`);
          break;
        }
        const receipt = await this.send(
          { kind: "refund", coin: c.mint, wallet: it.wallet, amount: it.amount.toString() },
          c.quote === NATIVE
            ? // Montra's RPC carries a plain HYPE transfer to any address on at most 100,000 gas
              { to: it.wallet as Address, value: it.amount, gasCap: 100_000n }
            : { to: c.quote as Address, data: encodeFunctionData({ abi: tokenAbi, functionName: "transfer", args: [it.wallet as Address, it.amount] }) },
        );
        sent.push({ wallet: it.wallet, amount: it.amount, tx: receipt.transactionHash });
      } catch (e) {
        if (e instanceof Busy) {
          if (!sent.length) throw e;
          break;
        }
        if (!(e instanceof Unsendable)) {
          log(`insure ${c.symbol}: ${(e as Error).message.split("\n")[0]!.slice(0, 160)}`);
          break;
        }
        // this wallet can't take the payment (a contract that refuses it, say): its claim stays queued and is tried again tomorrow
        kvSet(skip, now());
        log(`insure ${c.symbol}: refund to ${it.wallet} can't be sent (${e.message.slice(0, 140)}); trying again in a day`);
      }
    }
    return sent;
  }

  /** Once a minute: follow up on a transaction still in the journal, and burn anything a buyback left behind. */
  private async upkeep() {
    if (this.upkeeps++ % 10 === 0) await this.readAddresses().catch(() => undefined);
    try {
      await this.exclusive(() => this.settle());
      for (const { k } of all<{ k: string }>("SELECT k FROM kv WHERE k LIKE ?", `${TO_BURN}%`)) {
        if (lease.state === "stopping") return;
        const mint = k.slice(TO_BURN.length);
        await this.attempt(`burn:${mint}`, () => this.burnHeld(mint));
      }
    } catch (e) {
      if (!(e instanceof Busy) && !(e instanceof Resting)) throw e;
    }
  }
}
