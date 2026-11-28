import { existsSync, readFileSync } from "node:fs";
import { CpAmm, SwapMode as DammSwapMode, getUnClaimLpFee } from "@meteora-ag/cp-amm-sdk";
import {
  ActivationType,
  DAMM_V2_MIGRATION_FEE_ADDRESS,
  DynamicBondingCurveClient,
  MigrationFeeOption,
  SwapMode,
  deriveDbcPoolAddress,
  getCurrentPoint,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createBurnCheckedInstruction,
  createCloseAccountInstruction,
  createTransferCheckedInstruction,
  getExtensionTypes,
  getMint,
  getTransferFeeConfig,
  unpackMint,
  type Mint,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  type VersionedTransactionResponse,
} from "@solana/web3.js";
import BN from "bn.js";
import bs58 from "bs58";
import {
  COIN_DECIMALS,
  CONFIG_DRIFT_BPS,
  GRADUATION_MCAP_USD,
  NATIVE_MINT,
  START_MCAP_USD,
  type Balances,
  type LaunchRequest,
  type LaunchResponse,
  type PairSetup,
  type SwapQuote,
  type SwapRequest,
  type SwapResponse,
  type SwapSide,
  type TxEnvelope,
} from "@eq/shared";
import { config, log } from "../config";
import { all, big, kvGet, kvSet, one, run, type CoinRow, type ConfigRow } from "../db";
import { SUPPLY_RAW } from "../curve";
import { UserError, type Engine, type Job } from "../engine";
import { coinByPool, getCoin, recordLaunch, recordTrade, setSystemWallets } from "../ledger";
import { activeConfig, configCurve, currentTargets, quoteDecimals, quoteRow } from "../prices";
import { accountKeys, asBig, asKey, decodeEvents, field, priceFromQ64, swapsOf } from "./events";
import { configParams } from "./params";

const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** DBC errors meaning Meteora refuses the quote mint itself (by name, or Anchor's hex code). */
const QUOTE_REJECTED = /\b(InvalidQuoteMint|UnsupportNativeMintToken2022|InvalidTokenBadge|QuoteMintHasNonZeroTransferFee)\b|custom program error: 0x(1778|178c|17c0|17c1)\b/i;
const LOW_SOL = /insufficient lamports|insufficient funds|no record of a prior credit/i;
/** Token-2022 extensions Meteora takes on a quote without a token badge. */
const PLAIN_EXTENSIONS = [ExtensionType.MetadataPointer, ExtensionType.TokenMetadata, ExtensionType.TransferFeeConfig];
const MAX_INGEST_TRIES = 5;

const hasTransferFee = (mint: Mint) => {
  const fee = getTransferFeeConfig(mint);
  return (
    !!fee &&
    (!fee.transferFeeConfigAuthority.equals(PublicKey.default) || fee.olderTransferFee.transferFeeBasisPoints > 0 || fee.newerTransferFee.transferFeeBasisPoints > 0)
  );
};

/** The treasury keypair: a path to a solana-keygen JSON file, or a base58 secret key. */
export function loadTreasury(spec: string): Keypair {
  if (existsSync(spec)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(spec, "utf8")) as number[]));
  try {
    return Keypair.fromSecretKey(bs58.decode(spec));
  } catch {
    throw new Error("TREASURY_KEY is missing or not a valid private key. Paste the treasury wallet's private key (Phantom: Settings > your account > Show Private Key).");
  }
}

/**
 * The launchpad on Solana. Pools are Meteora DBC pools (DAMM v2 after graduation). There is no custom program: the
 * treasury is a plain wallet the backend holds the key to, set as the fee claimer of every config. Users sign their
 * own launches and swaps; the treasury signs its claims, buybacks + burns, and refunds.
 */
export class ChainEngine implements Engine {
  readonly demo = false;
  readonly treasury: string;
  private conn: Connection;
  private dbc: DynamicBondingCurveClient;
  private damm: CpAmm;
  private programs = new Map<string, PublicKey>();
  private configInFlight = new Map<string, Promise<ConfigRow>>();

  constructor(private key: Keypair) {
    this.treasury = key.publicKey.toBase58();
    this.conn = new Connection(config.rpc, "confirmed");
    this.dbc = new DynamicBondingCurveClient(this.conn, "confirmed");
    this.damm = new CpAmm(this.conn);
  }

  async start() {
    setSystemWallets([this.treasury]);
    const sol = (await this.conn.getBalance(this.key.publicKey)) / 1e9;
    if (sol < 0.05) log(`warning: the treasury holds ${sol} SOL. Fund it (~0.5 SOL) so it can pay for configs, claims, buybacks and refunds.`);
  }

  jobs(): Job[] {
    return [
      { name: "index", ms: config.pollMs, run: () => this.poll() },
      { name: "migrate", ms: 60_000, run: () => this.migrateCompleted() },
    ];
  }

  // ---------------------------------------------------------------- plumbing

  private pk = (s: string) => new PublicKey(s);

  private async tokenProgram(mint: string): Promise<PublicKey> {
    if (mint === NATIVE_MINT) return TOKEN_PROGRAM_ID;
    let p = this.programs.get(mint);
    if (!p) {
      const info = await this.conn.getAccountInfo(this.pk(mint));
      if (!info) throw new Error(`mint ${mint} not found`);
      p = info.owner;
      this.programs.set(mint, p);
    }
    return p;
  }

  private ata(owner: string | PublicKey, mint: string, program: PublicKey) {
    return PublicKey.findProgramAddressSync(
      [(typeof owner === "string" ? this.pk(owner) : owner).toBuffer(), program.toBuffer(), this.pk(mint).toBuffer()],
      ASSOCIATED_TOKEN_PROGRAM_ID,
    )[0];
  }

  private memo(text: string) {
    return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: this.key.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(text, "utf8") });
  }

  /** Signs with the treasury (and any extra keys) and sends; waits for confirmation. */
  private async send(tx: Transaction, extra: Keypair[] = []): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await this.conn.getLatestBlockhash("confirmed");
    if (!tx.instructions.some((i) => i.programId.equals(ComputeBudgetProgram.programId)))
      tx.instructions.unshift(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: config.priorityMicrolamports }));
    tx.feePayer = this.key.publicKey;
    tx.recentBlockhash = blockhash;
    tx.sign(this.key, ...extra);
    const sig = await this.conn.sendRawTransaction(tx.serialize(), { maxRetries: 3 });
    const res = await this.conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed").catch(async (e: Error) => {
      // the confirmation can time out on a transaction that landed: ask once before calling it failed
      const status = await this.conn.getSignatureStatus(sig, { searchTransactionHistory: true });
      if (status.value?.confirmationStatus && !status.value.err) return { value: { err: null } };
      throw e;
    });
    if (res.value.err) throw new Error(`transaction ${sig} failed: ${JSON.stringify(res.value.err)}`);
    return sig;
  }

  /** A transaction for the user's wallet to sign, partially signed by any keys it needs (a new mint, a config). */
  private async forUser(tx: Transaction, user: string, cosigners: Keypair[] = []): Promise<TxEnvelope> {
    const { blockhash, lastValidBlockHeight } = await this.conn.getLatestBlockhash("confirmed");
    if (!tx.instructions.some((i) => i.programId.equals(ComputeBudgetProgram.programId)))
      tx.instructions.unshift(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: config.priorityMicrolamports }));
    tx.feePayer = this.pk(user);
    tx.recentBlockhash = blockhash;
    if (cosigners.length) tx.partialSign(...cosigners);
    return { tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), demo: false, lastValidBlockHeight };
  }

  /** The treasury's quote ATA as the referral account, so Meteora's referral rebate comes back to the treasury too. */
  private async referral(quote: string): Promise<PublicKey | null> {
    const program = await this.tokenProgram(quote);
    const ata = this.ata(this.key.publicKey, quote, program);
    if (await this.conn.getAccountInfo(ata)) return ata;
    const ix = createAssociatedTokenAccountIdempotentInstruction(this.key.publicKey, ata, this.key.publicKey, this.pk(quote), program);
    this.send(new Transaction().add(ix)).catch((e: Error) => log(`referral ATA ${quote}: ${e.message}`));
    return null;
  }

  // ---------------------------------------------------------------- reads

  async balances(owner: string): Promise<Balances> {
    const pk = this.pk(owner);
    const [sol, a, b] = await Promise.all([
      this.conn.getBalance(pk),
      this.conn.getParsedTokenAccountsByOwner(pk, { programId: TOKEN_PROGRAM_ID }),
      this.conn.getParsedTokenAccountsByOwner(pk, { programId: TOKEN_2022_PROGRAM_ID }),
    ]);
    const tokens: Record<string, string> = {};
    for (const acc of [...a.value, ...b.value]) {
      const info = acc.account.data.parsed.info as { mint: string; tokenAmount: { amount: string } };
      tokens[info.mint] = (big(tokens[info.mint]) + big(info.tokenAmount.amount)).toString();
    }
    return { sol: (BigInt(sol) + big(tokens[NATIVE_MINT])).toString(), tokens };
  }

  // ---------------------------------------------------------------- configs

  async ensureConfig(quote: string): Promise<ConfigRow> {
    const q = quoteRow(quote);
    if (!q || !q.available) throw new UserError("That quote asset isn't available.");
    const cfg = activeConfig(quote);
    if (cfg && currentTargets(cfg) && Math.abs(q.usd - cfg.quote_usd) / cfg.quote_usd < CONFIG_DRIFT_BPS / 10_000) return cfg;
    if (q.category === "custom") {
      const pending = await this.landedCustomConfig(quote);
      if (pending) return pending;
      throw new UserError(`Set up the ${q.symbol} pair first.`);
    }
    let p = this.configInFlight.get(quote);
    if (!p) {
      p = this.createConfig(quote, q.usd).finally(() => this.configInFlight.delete(quote));
      this.configInFlight.set(quote, p);
    }
    return p;
  }

  private async buildConfig(quote: string, usd: number, payer: PublicKey) {
    const program = await this.tokenProgram(quote);
    const mint = await getMint(this.conn, this.pk(quote), "confirmed", program);
    const params = configParams(usd, mint.decimals, hasTransferFee(mint));
    const kp = Keypair.generate();
    const tx = await this.dbc.partner.createConfig2({
      ...params,
      config: kp.publicKey,
      feeClaimer: this.key.publicKey,
      leftoverReceiver: this.key.publicKey,
      quoteMint: this.pk(quote),
      payer,
      transferFeeParameters: null,
    });
    return { tx, kp, params, decimals: mint.decimals };
  }

  private insertConfig(address: string, quote: string, usd: number, threshold: string, decimals: number) {
    run("UPDATE config SET active = 0 WHERE quote = ?", quote);
    run(
      "INSERT OR IGNORE INTO config (address, quote, quote_usd, threshold, start_mcap, grad_mcap, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      address,
      quote,
      usd,
      threshold,
      START_MCAP_USD,
      GRADUATION_MCAP_USD,
      Math.floor(Date.now() / 1000),
    );
    run("UPDATE quote SET decimals = ? WHERE mint = ?", decimals, quote);
  }

  private async createConfig(quote: string, usd: number) {
    const symbol = quoteRow(quote)?.symbol ?? quote;
    const { tx, kp, params, decimals } = await this.buildConfig(quote, usd, this.key.publicKey);
    try {
      const sig = await this.send(tx, [kp]);
      log(`config ${kp.publicKey.toBase58()} for ${symbol} at $${usd} (${sig})`);
    } catch (e) {
      const msg = (e as Error).message;
      if (QUOTE_REJECTED.test(msg)) {
        run("UPDATE quote SET available = 0, error = ? WHERE mint = ?", msg.slice(0, 300), quote);
        throw new UserError("Meteora doesn't accept this quote asset yet.");
      }
      if (LOW_SOL.test(msg)) throw new UserError(`Launches on ${symbol} open once the treasury is topped up with SOL.`);
      throw e;
    }
    this.insertConfig(kp.publicKey.toBase58(), quote, usd, params.migrationQuoteThreshold.toString(), decimals);
    return activeConfig(quote)!;
  }

  async checkQuoteMint(address: string) {
    const info = await this.conn.getAccountInfo(this.pk(address), "confirmed");
    if (!info || !(info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID))) throw new UserError("That address isn't a token mint.");
    const mint = unpackMint(this.pk(address), info, info.owner);
    if (mint.freezeAuthority) throw new UserError("This token's issuer can freeze accounts (the pool's too). Pick a token without a freeze authority.");
    if (getExtensionTypes(mint.tlvData).some((e) => !PLAIN_EXTENSIONS.includes(e)) || hasTransferFee(mint))
      throw new UserError("This token uses Token-2022 features Meteora only allows on tokens it has approved.");
    this.programs.set(address, info.owner);
    return { decimals: mint.decimals };
  }

  /** Custom pairs: the launcher's wallet pays the new config's rent, so made-up pairs can't drain the treasury. */
  async pairSetup(wallet: string, quote: string): Promise<PairSetup> {
    const q = quoteRow(quote);
    if (!q || !q.available) throw new UserError("That quote asset isn't available.");
    const cfg = activeConfig(quote);
    if (q.category !== "custom") return { tx: null, demo: false, config: cfg?.address ?? null, rentLamports: "0" };
    const ready = cfg && currentTargets(cfg) && Math.abs(q.usd - cfg.quote_usd) / cfg.quote_usd < CONFIG_DRIFT_BPS / 10_000 ? cfg : await this.landedCustomConfig(quote);
    if (ready) return { tx: null, demo: false, config: ready.address, rentLamports: "0" };
    const { tx, kp, params, decimals } = await this.buildConfig(quote, q.usd, this.pk(wallet)).catch((e: Error) => {
      throw new UserError(`Meteora can't set up a ${q.symbol} pair: ${e.message.slice(0, 160)}`);
    });
    kvSet(`pending-config:${kp.publicKey.toBase58()}`, JSON.stringify({ quote, usd: q.usd, threshold: params.migrationQuoteThreshold.toString(), decimals, at: Date.now() }));
    const rent = await this.conn.getMinimumBalanceForRentExemption(this.dbc.program.account.poolConfig.size);
    return { ...(await this.forUser(tx, wallet, [kp])), config: kp.publicKey.toBase58(), rentLamports: String(rent) };
  }

  /** A custom pair's config a launcher paid for that has landed since. */
  private async landedCustomConfig(quote: string) {
    for (const r of all<{ k: string; v: string }>("SELECT k, v FROM kv WHERE k LIKE 'pending-config:%'")) {
      const p = JSON.parse(r.v) as { quote: string; usd: number; threshold: string; decimals: number; at: number };
      if (p.quote !== quote) continue;
      const address = r.k.slice("pending-config:".length);
      const info = await this.conn.getAccountInfo(this.pk(address), "confirmed");
      if (!info?.owner.equals(this.dbc.program.programId)) {
        if (Date.now() - p.at > 15 * 60_000) run("DELETE FROM kv WHERE k = ?", r.k);
        continue;
      }
      this.insertConfig(address, quote, p.usd, p.threshold, p.decimals);
      run("DELETE FROM kv WHERE k = ?", r.k);
      return activeConfig(quote)!;
    }
    return undefined;
  }

  // ---------------------------------------------------------------- launch

  async launch(req: LaunchRequest, metadataUri: (mint: string) => Promise<string>): Promise<LaunchResponse> {
    const cfg = await this.ensureConfig(req.quote);
    const mint = Keypair.generate();
    const mintAddr = mint.publicKey.toBase58();
    const uri = await metadataUri(mintAddr);
    kvSet(`launch:${mintAddr}`, JSON.stringify({ ...req, uri }));
    const user = this.pk(req.wallet);
    const initial = big(req.initialBuy);
    const tx = await this.dbc.creator.createPoolWithFirstBuy({
      createPoolParam: { name: req.name, symbol: req.symbol, uri, payer: user, poolCreator: user, config: this.pk(cfg.address), baseMint: mint.publicKey },
      firstBuyParam:
        initial > 0n
          ? { buyer: user, receiver: user, buyAmount: new BN(initial.toString()), minimumAmountOut: new BN(0), referralTokenAccount: await this.referral(req.quote) }
          : undefined,
    });
    const pool = deriveDbcPoolAddress(this.pk(req.quote), mint.publicKey, this.pk(cfg.address)).toBase58();
    return { ...(await this.forUser(tx, req.wallet, [mint])), mint: mintAddr, pool };
  }

  // ---------------------------------------------------------------- trading

  async swapQuote(c: CoinRow, side: SwapSide, amount: bigint, slippageBps: number): Promise<SwapQuote> {
    if (c.damm_pool) {
      const poolState = await this.damm.fetchPoolState(this.pk(c.damm_pool));
      const time = await this.conn.getBlockTime(await this.conn.getSlot());
      const q = this.damm.getQuote2({
        inputTokenMint: side === "buy" ? this.pk(c.quote) : this.pk(c.mint),
        slippage: slippageBps / 100,
        currentPoint: new BN(time ?? Math.floor(Date.now() / 1000)),
        poolState,
        tokenADecimal: COIN_DECIMALS,
        tokenBDecimal: quoteDecimals(c.quote),
        hasReferral: true,
        swapMode: DammSwapMode.ExactIn,
        amountIn: new BN(amount.toString()),
      });
      const fee = asBig(q.claimingFee) + asBig(q.protocolFee) + asBig(q.compoundingFee) + asBig(q.referralFee);
      const out = asBig(q.outputAmount);
      return {
        side,
        amountIn: amount.toString(),
        amountOut: out.toString(),
        minOut: asBig(q.minimumAmountOut ?? (out * BigInt(10_000 - slippageBps)) / 10_000n).toString(),
        fee: fee.toString(),
        feeBps: 300,
        priceImpact: Number(q.priceImpact.toString()) / 100,
        venue: "damm",
      };
    }
    const [virtualPool, poolConfig] = await Promise.all([this.dbc.state.getPool(c.pool), this.dbc.state.getPoolConfig(c.config)]);
    if (!virtualPool || !poolConfig) throw new UserError("Pool not found on-chain yet. Try again in a few seconds.");
    const currentPoint = await getCurrentPoint(this.conn, poolConfig.activationType as ActivationType);
    const q = this.dbc.pool.swapQuote2({
      virtualPool,
      config: poolConfig,
      swapBaseForQuote: side === "sell",
      hasReferral: true,
      eligibleForFirstSwapWithMinFee: false,
      currentPoint,
      slippageBps,
      swapMode: SwapMode.ExactIn,
      amountIn: new BN(amount.toString()),
    });
    const fee = asBig(q.tradingFee) + asBig(q.protocolFee) + asBig(q.referralFee);
    const out = asBig(q.outputAmount);
    const before = Number(asBig(virtualPool.poolState.sqrtPrice)) ** 2;
    const after = Number(asBig(q.nextSqrtPrice)) ** 2;
    return {
      side,
      amountIn: amount.toString(),
      amountOut: out.toString(),
      minOut: asBig(q.minimumAmountOut ?? (out * BigInt(10_000 - slippageBps)) / 10_000n).toString(),
      fee: fee.toString(),
      feeBps: 300,
      priceImpact: before > 0 ? Math.abs(after - before) / before : 0,
      venue: "dbc",
    };
  }

  private async swapTx(c: CoinRow, owner: PublicKey, side: SwapSide, amount: bigint, minOut: bigint) {
    const referralTokenAccount = await this.referral(c.quote);
    if (c.damm_pool) {
      const poolState = await this.damm.fetchPoolState(this.pk(c.damm_pool));
      return this.damm.swap2({
        payer: owner,
        pool: this.pk(c.damm_pool),
        inputTokenMint: side === "buy" ? poolState.tokenBMint : poolState.tokenAMint,
        outputTokenMint: side === "buy" ? poolState.tokenAMint : poolState.tokenBMint,
        tokenAMint: poolState.tokenAMint,
        tokenBMint: poolState.tokenBMint,
        tokenAVault: poolState.tokenAVault,
        tokenBVault: poolState.tokenBVault,
        tokenAProgram: await this.tokenProgram(poolState.tokenAMint.toBase58()),
        tokenBProgram: await this.tokenProgram(poolState.tokenBMint.toBase58()),
        referralTokenAccount,
        poolState,
        swapMode: DammSwapMode.ExactIn,
        amountIn: new BN(amount.toString()),
        minimumAmountOut: new BN(minOut.toString()),
      });
    }
    return this.dbc.pool.swap2({
      owner,
      pool: this.pk(c.pool),
      swapBaseForQuote: side === "sell",
      referralTokenAccount,
      swapMode: SwapMode.ExactIn,
      amountIn: new BN(amount.toString()),
      minimumAmountOut: new BN(minOut.toString()),
    });
  }

  async swap(c: CoinRow, req: SwapRequest): Promise<SwapResponse> {
    const amount = big(req.amount);
    const quote = await this.swapQuote(c, req.side, amount, req.slippageBps);
    const tx = await this.swapTx(c, this.pk(req.wallet), req.side, amount, big(quote.minOut));
    return { ...(await this.forUser(tx, req.wallet)), quote };
  }

  // ---------------------------------------------------------------- treasury: claim, buyback + burn, refunds

  /** Native SOL fees arrive unwrapped; any wSOL left in the treasury (a DAMM claim) is unwrapped too. */
  private async unwrapSol() {
    const ata = this.ata(this.key.publicKey, NATIVE_MINT, TOKEN_PROGRAM_ID);
    if (!(await this.conn.getAccountInfo(ata))) return;
    await this.send(new Transaction().add(createCloseAccountInstruction(ata, this.key.publicKey, this.key.publicKey, [], TOKEN_PROGRAM_ID)));
  }

  /** What the treasury holds of a quote right now, raw. */
  private async treasuryBalance(quote: string) {
    if (quote === NATIVE_MINT) return BigInt(await this.conn.getBalance(this.key.publicKey));
    const ata = this.ata(this.key.publicKey, quote, await this.tokenProgram(quote));
    return this.conn
      .getTokenAccountBalance(ata, "confirmed")
      .then((b) => BigInt(b.value.amount))
      .catch(() => 0n);
  }

  async claimFees(c: CoinRow) {
    const before = await this.treasuryBalance(c.quote);
    let sig = "";
    // what the program says is claimable, summed over what was claimed
    let expected = 0n;
    if (!c.damm_pool) {
      const metrics = await this.dbc.state.getPoolFeeMetrics(c.pool);
      const pending = asBig(metrics.current.partnerQuoteFee);
      if (pending === 0n) return { amount: 0n, tx: "" };
      expected = pending;
      const tx = await this.dbc.partner.claimPartnerTradingFee({
        feeClaimer: this.key.publicKey,
        payer: this.key.publicKey,
        pool: this.pk(c.pool),
        maxBaseAmount: new BN(0),
        maxQuoteAmount: new BN(pending.toString()),
        receiver: this.key.publicKey,
      });
      sig = await this.send(tx);
    } else {
      // graduated: the treasury owns the permanently locked LP position(s)
      const pool = this.pk(c.damm_pool);
      const poolState = await this.damm.fetchPoolState(pool);
      for (const p of await this.damm.getUserPositionByPool(pool, this.key.publicKey)) {
        const fee = asBig(getUnClaimLpFee(poolState, p.positionState).feeTokenB);
        if (fee === 0n) continue;
        expected += fee;
        const tx = await this.damm.claimPositionFee2({
          owner: this.key.publicKey,
          position: p.position,
          pool,
          positionNftAccount: p.positionNftAccount,
          tokenAMint: poolState.tokenAMint,
          tokenBMint: poolState.tokenBMint,
          tokenAVault: poolState.tokenAVault,
          tokenBVault: poolState.tokenBVault,
          tokenAProgram: await this.tokenProgram(poolState.tokenAMint.toBase58()),
          tokenBProgram: await this.tokenProgram(poolState.tokenBMint.toBase58()),
          receiver: this.key.publicKey,
          feePayer: this.key.publicKey,
        });
        sig = await this.send(tx);
      }
      if (c.quote === NATIVE_MINT) await this.unwrapSol();
    }
    if (!sig) return { amount: 0n, tx: "" };
    // SOL: exactly what was claimable (the claim's network fee is the treasury's own cost, not the coin's).
    // Tokens: what actually arrived, which is less than claimable when a Token-2022 quote takes a transfer fee.
    // The keeper never runs a claim alongside a refund or buyback, so the balance difference is the claim alone.
    if (c.quote === NATIVE_MINT) return { amount: expected, tx: sig };
    const after = await this.treasuryBalance(c.quote);
    const arrived = after > before ? after - before : 0n;
    return { amount: arrived < expected ? arrived : expected, tx: sig };
  }

  async buyAndBurn(c: CoinRow, spend: bigint, slippageBps: number) {
    const have = await this.treasuryBalance(c.quote);
    // keep SOL for the treasury's own network fees
    const usable = c.quote === NATIVE_MINT ? have - 20_000_000n : have;
    const amount = spend < usable ? spend : usable;
    if (amount <= 0n) return { spent: 0n, tokens: 0n, tx: "" };
    const quote = await this.swapQuote(c, "buy", amount, slippageBps);
    const swapTx = await this.swapTx(c, this.key.publicKey, "buy", amount, big(quote.minOut));
    const swapSig = await this.send(swapTx);
    // burn everything the treasury holds of the coin: it never keeps any
    const program = await this.tokenProgram(c.mint);
    const ata = this.ata(this.key.publicKey, c.mint, program);
    const held = await this.conn
      .getTokenAccountBalance(ata, "confirmed")
      .then((b) => BigInt(b.value.amount))
      .catch(() => 0n);
    let burnSig = swapSig;
    if (held > 0n) {
      burnSig = await this.send(
        new Transaction().add(createBurnCheckedInstruction(ata, this.pk(c.mint), this.key.publicKey, held, c.decimals, [], program), this.memo(`equalize:burn:${c.mint}`)),
      );
    }
    return { spent: amount, tokens: held, tx: burnSig };
  }

  async payout(c: CoinRow, items: { wallet: string; amount: bigint }[]) {
    const out: { wallet: string; amount: bigint; tx: string }[] = [];
    const native = c.quote === NATIVE_MINT;
    const program = native ? TOKEN_PROGRAM_ID : await this.tokenProgram(c.quote);
    const decimals = quoteDecimals(c.quote);
    const source = native ? null : this.ata(this.key.publicKey, c.quote, program);
    let budget = await this.treasuryBalance(c.quote);
    if (native) budget -= 20_000_000n;
    const perTx = native ? 16 : 5;
    for (let i = 0; i < items.length; i += perTx) {
      const batch = items.slice(i, i + perTx).filter((it) => it.amount > 0n);
      const fits = batch.filter((it) => {
        if (it.amount > budget) return false;
        budget -= it.amount;
        return true;
      });
      if (!fits.length) break;
      const tx = new Transaction();
      for (const it of fits) {
        if (native) tx.add(SystemProgram.transfer({ fromPubkey: this.key.publicKey, toPubkey: this.pk(it.wallet), lamports: it.amount }));
        else {
          const dest = this.ata(it.wallet, c.quote, program);
          tx.add(
            createAssociatedTokenAccountIdempotentInstruction(this.key.publicKey, dest, this.pk(it.wallet), this.pk(c.quote), program),
            createTransferCheckedInstruction(source!, this.pk(c.quote), dest, this.key.publicKey, it.amount, decimals, [], program),
          );
        }
      }
      tx.add(this.memo(`equalize:refund:${c.mint}`));
      try {
        const sig = await this.send(tx);
        for (const it of fits) out.push({ ...it, tx: sig });
      } catch (e) {
        log(`refund batch ${c.symbol}: ${(e as Error).message}`);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- indexing

  /** Walks new signatures of every config (launches, curve swaps) and graduated pool (DAMM swaps), oldest first. */
  private async poll() {
    const addresses = [
      ...all<{ address: string }>("SELECT address FROM config").map((r) => r.address),
      ...all<{ damm_pool: string }>("SELECT damm_pool FROM coin WHERE damm_pool IS NOT NULL").map((r) => r.damm_pool),
    ];
    for (const address of addresses) {
      const cursor = kvGet(`cursor:${address}`);
      const sigs = await this.conn.getSignaturesForAddress(this.pk(address), { until: cursor, limit: 500 }, "confirmed");
      for (const s of [...sigs].reverse()) {
        if (!s.err) {
          try {
            await this.ingest(s.signature);
          } catch (e) {
            const tries = Number(kvGet(`fail:${s.signature}`) ?? 0) + 1;
            kvSet(`fail:${s.signature}`, tries);
            log(`index ${s.signature}: ${(e as Error).message}${tries >= MAX_INGEST_TRIES ? " (skipped)" : ""}`);
            if (tries < MAX_INGEST_TRIES) break;
          }
        }
        kvSet(`cursor:${address}`, s.signature);
      }
    }
  }

  async ingest(signature: string) {
    if (one("SELECT 1 FROM kv WHERE k = ?", `seen:${signature}`)) return;
    const tx = await this.conn.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    if (!tx || tx.meta?.err) return;
    await this.handle(tx, signature);
    kvSet(`seen:${signature}`, 1);
  }

  private async handle(tx: VersionedTransactionResponse, signature: string) {
    const ts = tx.blockTime ?? Math.floor(Date.now() / 1000);
    const keys = accountKeys(tx);
    const trader = keys[0]!;
    const events = decodeEvents(tx);
    for (const ev of events) {
      if (ev.program === "dbc" && ev.name === "EvtInitializePool") {
        await this.onLaunch(asKey(field(ev.data, "pool")), asKey(field(ev.data, "config")), asKey(field(ev.data, "creator")), asKey(field(ev.data, "base_mint")), ts);
      } else if (ev.program === "dbc" && ev.name === "EvtCurveComplete") {
        const c = coinByPool(asKey(field(ev.data, "pool")));
        if (c) run("UPDATE coin SET graduated = 1, graduated_at = COALESCE(graduated_at, ?) WHERE mint = ?", ts, c.mint);
      }
    }
    let i = 0;
    for (const f of swapsOf(events)) {
      const c = coinByPool(f.pool);
      if (!c) continue;
      const { sqrt, price } = priceFromQ64(f.sqrtQ64, COIN_DECIMALS, quoteDecimals(c.quote));
      // the referral rebate is the treasury's only when the referral account was the treasury's
      const ours = keys.includes(this.ata(this.key.publicKey, c.quote, await this.tokenProgram(c.quote)).toBase58());
      recordTrade({
        id: `${signature}:${i++}`,
        coin: c.mint,
        wallet: trader,
        isBuy: f.isBuy,
        quoteAmount: f.quoteAmount,
        tokenAmount: f.tokenAmount,
        fee: f.fee,
        claimable: f.claimable + (ours ? f.referral : 0n),
        price,
        sqrtPrice: sqrt,
        quoteReserve: c.damm_pool ? undefined : f.quoteReserve,
        ts,
        tx: signature,
      });
    }
  }

  private async onLaunch(pool: string, cfgAddress: string, creator: string, mint: string, ts: number) {
    if (getCoin(mint)) return;
    const cfg = one<ConfigRow>("SELECT * FROM config WHERE address = ?", cfgAddress);
    if (!cfg) return; // not one of ours
    const saved = kvGet(`launch:${mint}`);
    const meta: Partial<LaunchRequest> & { uri?: string } = saved ? JSON.parse(saved) : await this.readMetadata(mint);
    const curve = configCurve(cfg);
    recordLaunch({
      mint,
      pool,
      config: cfgAddress,
      quote: cfg.quote,
      name: meta.name ?? "Unknown",
      symbol: meta.symbol ?? "???",
      image: meta.image ?? "",
      description: meta.description ?? "",
      website: meta.website ?? "",
      twitter: meta.twitter ?? "",
      telegram: meta.telegram ?? "",
      uri: meta.uri ?? "",
      creator,
      createdAt: ts,
      sqrtStart: curve.sqrtStart,
      sqrtMig: curve.sqrtMig,
      liquidity: curve.liquidity,
      threshold: big(cfg.threshold),
      supply: SUPPLY_RAW,
    });
    log(`launch $${meta.symbol} ${mint}`);
  }

  /** Name, symbol and image from the Metaplex metadata account, for pools created outside the site. */
  private async readMetadata(mint: string): Promise<Partial<LaunchRequest> & { uri?: string }> {
    const METAPLEX = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
    const [pda] = PublicKey.findProgramAddressSync([Buffer.from("metadata"), METAPLEX.toBuffer(), this.pk(mint).toBuffer()], METAPLEX);
    const info = await this.conn.getAccountInfo(pda);
    if (!info) return {};
    const d = info.data;
    let o = 1 + 32 + 32;
    const str = () => {
      const len = d.readUInt32LE(o);
      o += 4;
      const s = d.subarray(o, o + len).toString("utf8").replace(/\0/g, "").trim();
      o += len;
      return s;
    };
    const name = str();
    const symbol = str();
    const uri = str();
    let json: { image?: string; description?: string; extensions?: Record<string, string> } = {};
    try {
      json = (await (await fetch(uri, { signal: AbortSignal.timeout(5000) })).json()) as typeof json;
    } catch {
      // metadata host down; keep what's on-chain
    }
    return { name, symbol, uri, image: json.image ?? "", description: json.description ?? "", website: json.extensions?.website ?? "", twitter: json.extensions?.twitter ?? "", telegram: json.extensions?.telegram ?? "" };
  }

  /** Finds graduated coins' DAMM v2 pools, and migrates completed curves Meteora's keepers haven't picked up. */
  private async migrateCompleted() {
    for (const c of all<CoinRow>("SELECT * FROM coin WHERE graduated = 1 AND damm_pool IS NULL")) {
      const pool = await this.dbc.state.getPool(c.pool);
      if (!pool) continue;
      if (Number(pool.poolState.isMigrated) === 1) {
        const found = (await this.damm.fetchPoolStatesByTokenAMint(this.pk(c.mint))).find((p) => p.account.tokenBMint.toBase58() === c.quote);
        if (found) {
          run("UPDATE coin SET damm_pool = ? WHERE mint = ?", found.publicKey.toBase58(), c.mint);
          log(`$${c.symbol} graduated to DAMM v2 ${found.publicKey.toBase58()}`);
        }
        continue;
      }
      if (Date.now() / 1000 - (c.graduated_at ?? 0) < 120) continue;
      try {
        const res = await this.dbc.migration.migrateToDammV2({
          payer: this.key.publicKey,
          virtualPool: this.pk(c.pool),
          dammConfig: DAMM_V2_MIGRATION_FEE_ADDRESS[MigrationFeeOption.Customizable]!,
        } as unknown as Parameters<DynamicBondingCurveClient["migration"]["migrateToDammV2"]>[0]);
        await this.send(res.transaction, [res.firstPositionNftKeypair, res.secondPositionNftKeypair]);
        log(`migrated $${c.symbol} to DAMM v2`);
      } catch (e) {
        log(`migrate $${c.symbol}: ${(e as Error).message}`);
      }
    }
  }
}

