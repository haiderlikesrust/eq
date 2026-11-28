import { BorshCoder, type Idl } from "@coral-xyz/anchor";
import { CpAmmIdl } from "@meteora-ag/cp-amm-sdk";
import { DynamicBondingCurveIdl } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { PublicKey, type VersionedTransactionResponse } from "@solana/web3.js";
import bs58 from "bs58";
import BN from "bn.js";
import { DAMM_V2_PROGRAM_ID, DBC_PROGRAM_ID } from "@eq/shared";

/**
 * Meteora's programs emit Anchor events through a self-CPI (`emit_cpi!`): an inner instruction to the program itself
 * whose data is the event-ix tag, the event discriminator and the Borsh fields. Older versions log them as
 * `Program data:` lines instead; both are read.
 */
const EVENT_IX_TAG = Buffer.from("e445a52e51cb9a1d", "hex");
const coders = {
  dbc: new BorshCoder(DynamicBondingCurveIdl as unknown as Idl),
  damm: new BorshCoder(CpAmmIdl as unknown as Idl),
};
const programs: Record<string, keyof typeof coders> = { [DBC_PROGRAM_ID]: "dbc", [DAMM_V2_PROGRAM_ID]: "damm" };

export type DecodedEvent = { program: "dbc" | "damm"; name: string; data: Record<string, unknown> };

export function accountKeys(tx: VersionedTransactionResponse): string[] {
  const m = tx.transaction.message;
  const loaded = tx.meta?.loadedAddresses;
  return [...m.staticAccountKeys.map((k) => k.toBase58()), ...(loaded?.writable ?? []).map(String), ...(loaded?.readonly ?? []).map(String)];
}

export function decodeEvents(tx: VersionedTransactionResponse): DecodedEvent[] {
  const out: DecodedEvent[] = [];
  const keys = accountKeys(tx);
  for (const group of tx.meta?.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      const program = programs[keys[ix.programIdIndex] ?? ""];
      if (!program) continue;
      const data = Buffer.from(bs58.decode(ix.data));
      if (data.length < 16 || !data.subarray(0, 8).equals(EVENT_IX_TAG)) continue;
      const ev = coders[program].events.decode(data.subarray(8).toString("base64"));
      if (ev) out.push({ program, name: ev.name, data: ev.data as Record<string, unknown> });
    }
  }
  if (out.length) return out;
  let stack: string[] = [];
  for (const line of tx.meta?.logMessages ?? []) {
    const invoke = /^Program (\w+) invoke/.exec(line);
    if (invoke) stack.push(invoke[1]!);
    else if (/^Program \w+ (success|failed)/.test(line)) stack = stack.slice(0, -1);
    const program = programs[stack[stack.length - 1] ?? ""];
    if (program && line.startsWith("Program data: ")) {
      const ev = coders[program].events.decode(line.slice("Program data: ".length));
      if (ev) out.push({ program, name: ev.name, data: ev.data as Record<string, unknown> });
    }
  }
  return out;
}

/** Field access that works whether the coder kept the IDL's snake_case names or camelCased them. */
export function field<T = unknown>(obj: unknown, name: string): T {
  const o = obj as Record<string, unknown>;
  if (name in o) return o[name] as T;
  return o[name.replace(/_([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())] as T;
}

export const asBig = (v: unknown): bigint => {
  if (v === undefined || v === null) return 0n;
  if (BN.isBN(v)) return BigInt((v as BN).toString());
  if (typeof v === "bigint") return v;
  return BigInt(String(v));
};
export const asKey = (v: unknown) => (v instanceof PublicKey ? v.toBase58() : String(v));

/** A Q64.64 sqrt price (raw base/quote units) as a price in whole units: quote per coin. */
export const priceFromQ64 = (q64: bigint, baseDecimals: number, quoteDecimals: number) => {
  const sqrt = (Number(q64) / 2 ** 64) * Math.sqrt(10 ** (baseDecimals - quoteDecimals));
  return { sqrt, price: sqrt * sqrt };
};

export type SwapFacts = {
  pool: string;
  isBuy: boolean;
  /** Gross quote: paid incl. fee on a buy, before fee on a sell. */
  quoteAmount: bigint;
  tokenAmount: bigint;
  fee: bigint;
  /** Meteora's protocol share. */
  protocol: bigint;
  referral: bigint;
  /** Accrued to the partner (DBC) or the LP position (DAMM v2): the treasury's. */
  claimable: bigint;
  sqrtQ64: bigint;
  quoteReserve?: bigint;
};

/** DBC emits EvtSwap, EvtSwap2 and EvtSwap3 for one swap (older versions fewer): read only the newest kind present. */
export function swapsOf(events: DecodedEvent[]): SwapFacts[] {
  const newest = ["EvtSwap3", "EvtSwap2", "EvtSwap"].find((n) => events.some((e) => e.program === "dbc" && e.name === n));
  const out: SwapFacts[] = [];
  for (const ev of events) {
    if (ev.program === "dbc" && ev.name !== newest) continue;
    const f = swapFacts(ev);
    if (f) out.push(f);
  }
  return out;
}

export function swapFacts(ev: DecodedEvent): SwapFacts | null {
  const d = ev.data;
  const pool = asKey(field(d, "pool"));
  if (ev.program === "dbc") {
    const isBuy = Number(field(d, "trade_direction")) === 1; // QuoteToBase
    if (ev.name === "EvtSwap3") {
      const trading = asBig(field(d, "trading_fee"));
      const protocol = asBig(field(d, "protocol_fee"));
      const referral = asBig(field(d, "referral_fee"));
      const fee = trading + protocol + referral;
      const amountIn = asBig(field(d, "excluded_transfer_fee_amount_in"));
      const amountOut = asBig(field(d, "included_transfer_fee_amount_out"));
      return {
        pool,
        isBuy,
        quoteAmount: isBuy ? amountIn : amountOut + fee,
        tokenAmount: isBuy ? amountOut : amountIn,
        fee,
        protocol,
        referral,
        claimable: trading,
        sqrtQ64: asBig(field(d, "next_sqrt_price")),
        quoteReserve: asBig(field(d, "quote_reserve")),
      };
    }
    if (ev.name === "EvtSwap" || ev.name === "EvtSwap2") {
      const r = field<Record<string, unknown>>(d, "swap_result");
      const trading = asBig(field(r, "trading_fee"));
      const protocol = asBig(field(r, "protocol_fee"));
      const referral = asBig(field(r, "referral_fee"));
      const fee = trading + protocol + referral;
      const input = ev.name === "EvtSwap2" ? asBig(field(r, "included_fee_input_amount")) : asBig(field(r, "actual_input_amount"));
      const output = asBig(field(r, "output_amount"));
      return {
        pool,
        isBuy,
        quoteAmount: isBuy ? input : output + fee,
        tokenAmount: isBuy ? output : input,
        fee,
        protocol,
        referral,
        claimable: trading,
        sqrtQ64: asBig(field(r, "next_sqrt_price")),
        quoteReserve: ev.name === "EvtSwap2" ? asBig(field(d, "quote_reserve_amount")) : undefined,
      };
    }
    return null;
  }
  if (ev.name !== "EvtSwap2") return null;
  // DAMM v2: token A is the coin, token B the quote; fees are collected in the quote
  const isBuy = Number(field(d, "trade_direction")) === 1; // BtoA
  const r = field<Record<string, unknown>>(d, "swap_result");
  const claiming = asBig(field(r, "claiming_fee"));
  const compounding = asBig(field(r, "compounding_fee"));
  const protocol = asBig(field(r, "protocol_fee"));
  const referral = asBig(field(r, "referral_fee"));
  const fee = claiming + compounding + protocol + referral;
  const input = asBig(field(r, "included_fee_input_amount"));
  const output = asBig(field(r, "output_amount"));
  return {
    pool,
    isBuy,
    quoteAmount: isBuy ? input : output + fee,
    tokenAmount: isBuy ? output : input,
    fee,
    protocol,
    referral,
    claimable: claiming + compounding,
    sqrtQ64: asBig(field(r, "next_sqrt_price")),
  };
}
