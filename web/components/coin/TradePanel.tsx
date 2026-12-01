"use client";

import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Settings2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NATIVE, type CoinDetail } from "@eq/shared";
import { CoinAvatar } from "@/components/CoinAvatar";
import { QuoteLogo } from "@/components/QuoteChip";
import { TxStatus } from "@/components/TxStatus";
import { Button } from "@/components/ui";
import { useWalletModal } from "@/components/wallet/WalletModal";
import { client, useBalances, usePositions } from "@/lib/api";
import { amount, fromRaw, rawToInput, toRaw, usd } from "@/lib/format";
import { useTx } from "@/lib/tx";
import { useAddress } from "@/lib/wallet";
import { BurnIcon, RefundIcon } from "@/components/icons";

const SLIPPAGE = [50, 100, 300, 500];

function presets(c: CoinDetail): number[] {
  if (c.quote.mint === NATIVE) return [0.1, 0.5, 1, 5];
  const u = c.quote.usd || 1;
  return [10, 50, 100, 500].map((d) => {
    const v = d / u;
    const mag = 10 ** Math.floor(Math.log10(v));
    return Math.round(v / mag) * mag;
  });
}

export function TradePanel({ c }: { c: CoinDetail }) {
  const address = useAddress();
  const { open } = useWalletModal();
  const native = c.quote.mint === NATIVE;
  const { data: bal } = useBalances(address, native ? [c.mint] : [c.mint, c.quote.mint]);
  const { data: positions } = usePositions(address);
  const pos = positions?.find((p) => p.coin === c.mint);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [input, setInputRaw] = useState("");
  // a % chip or the balance sets an exact raw amount, so selling 100% leaves no dust
  const [exact, setExact] = useState<bigint | null>(null);
  const setInput = (v: string, raw: bigint | null = null) => {
    setInputRaw(v);
    setExact(raw);
  };
  const [slip, setSlip] = useState(100);
  const [showSlip, setShowSlip] = useState(false);
  const { run, state, busy, reset } = useTx();

  const inDec = side === "buy" ? c.quote.decimals : c.decimals;
  const outDec = side === "buy" ? c.decimals : c.quote.decimals;
  const raw = exact ?? toRaw(input, inDec);
  const quoteBal = BigInt(native ? (bal?.native ?? "0") : (bal?.tokens[c.quote.mint] ?? "0"));
  const coinBal = BigInt(bal?.tokens[c.mint] ?? "0");
  const have = side === "buy" ? quoteBal : coinBal;
  const over = !!address && raw > have;

  const [debounced, setDebounced] = useState(0n);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(raw), 220);
    return () => clearTimeout(t);
  }, [raw]);
  useEffect(() => {
    setInput("");
    reset();
  }, [side, reset]);

  const { data: q, error: qErr } = useQuery({
    queryKey: ["swap-quote", c.mint, side, debounced.toString(), slip],
    queryFn: () => client.swapQuote({ mint: c.mint, side, amount: debounced.toString(), slippageBps: slip }),
    enabled: debounced > 0n,
    refetchInterval: 6000,
    retry: false,
  });
  const fresh = q && debounced === raw;
  const outUi = fresh ? fromRaw(q.amountOut, outDec) : 0;

  // what this sale would realize, at the wallet's average cost
  const pnl = useMemo(() => {
    if (side !== "sell" || !fresh || !pos || pos.tokens <= 0) return null;
    const sold = fromRaw(raw, c.decimals);
    const cost = pos.costUi * Math.min(1, sold / pos.tokens);
    return { ui: outUi - cost, usd: (outUi - cost) * c.quote.usd };
  }, [side, fresh, pos, raw, c, outUi]);

  const submit = async () => {
    if (!address) return open();
    if (raw <= 0n || over) return;
    const done = await run(side === "buy" ? `Bought $${c.symbol}` : `Sold $${c.symbol}`, () =>
      client.swap({ mint: c.mint, wallet: address, side, amount: raw.toString(), slippageBps: slip }),
    );
    if (done) setInput("");
  };

  const sym = side === "buy" ? c.quote.symbol : c.symbol;
  return (
    <div className="surface p-4 sm:p-5">
      <div className="grid grid-cols-2 p-1 rounded-xl bg-sunk border border-line">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSide(s)}
            className={clsx(
              "h-9 rounded-lg text-sm font-medium capitalize transition-colors",
              side === s ? (s === "buy" ? "bg-up-soft text-up" : "bg-down-soft text-down") : "text-faint hover:text-muted",
            )}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="mt-4 well p-3.5 focus-within:border-line-strong transition-colors">
        <div className="flex items-center justify-between text-xs text-faint">
          <span>{side === "buy" ? "You pay" : "You sell"}</span>
          {address && (
            <button className="num hover:text-fg" onClick={() => setInput(rawToInput(have, inDec, side === "buy" ? 6 : 2), have)}>
              Balance {amount(fromRaw(have, inDec))}
            </button>
          )}
        </div>
        <div className="flex items-center gap-3 mt-2">
          <input
            inputMode="decimal"
            placeholder="0.00"
            value={input}
            onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setInput(e.target.value)}
            className="num flex-1 min-w-0 bg-transparent text-2xl font-medium tracking-tight outline-none placeholder:text-faint/60"
          />
          <span className="inline-flex items-center gap-1.5 h-8 pl-1.5 pr-2.5 rounded-lg bg-white/[0.05] text-sm font-medium shrink-0">
            {side === "buy" ? <QuoteLogo logo={c.quote.logo} symbol={c.quote.symbol} size={18} /> : <CoinAvatar mint={c.mint} symbol={c.symbol} image={c.image} size={18} />}
            {sym}
          </span>
        </div>
        <div className="mt-1 text-xs text-faint num h-4">
          {raw > 0n && (side === "buy" ? usd(fromRaw(raw, inDec) * c.quote.usd) : usd(fromRaw(raw, inDec) * c.priceUsd))}
        </div>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {side === "buy"
          ? presets(c).map((p) => (
              <button key={p} onClick={() => setInput(String(p))} className="h-8 rounded-lg border border-line text-xs text-muted hover:text-fg hover:border-line-strong num">
                {p} {native ? c.quote.symbol : ""}
              </button>
            ))
          : [25, 50, 75, 100].map((p) => (
              <button key={p} onClick={() => setInput(rawToInput((coinBal * BigInt(p)) / 100n, c.decimals, 2), (coinBal * BigInt(p)) / 100n)} className="h-8 rounded-lg border border-line text-xs text-muted hover:text-fg hover:border-line-strong num">
                {p}%
              </button>
            ))}
      </div>

      <div className="mt-4 space-y-2 text-[13px]">
        <div className="flex justify-between">
          <span className="text-faint">You receive</span>
          <span className="num font-medium">
            {fresh ? `${amount(outUi)} ${side === "buy" ? c.symbol : c.quote.symbol}` : "—"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-faint">Fee</span>
          <span className="num text-muted">{fresh ? `${amount(fromRaw(q.fee, c.quote.decimals))} ${c.quote.symbol}` : "3%"}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-faint">Price impact</span>
          <span className={clsx("num", fresh && q.priceImpact > 0.05 ? "text-down" : "text-muted")}>{fresh ? `${(q.priceImpact * 100).toFixed(2)}%` : "—"}</span>
        </div>
        <div className="flex justify-between items-center relative">
          <span className="text-faint">Slippage</span>
          <button onClick={() => setShowSlip((s) => !s)} className="inline-flex items-center gap-1 num text-muted hover:text-fg">
            {(slip / 100).toFixed(1)}% <Settings2 className="size-3.5" />
          </button>
          {showSlip && (
            <div className="absolute right-0 top-6 z-20 flex gap-1 p-1 rounded-xl surface-2 shadow-xl shadow-black/50">
              {SLIPPAGE.map((s) => (
                <button key={s} onClick={() => { setSlip(s); setShowSlip(false); }} className={clsx("h-7 px-2.5 rounded-lg text-xs num", s === slip ? "bg-elev-3 text-fg" : "text-muted hover:text-fg")}>
                  {(s / 100).toFixed(1)}%
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {pnl && (
        <div className={clsx("mt-3 rounded-xl px-3 py-2.5 text-xs leading-relaxed flex gap-2", pnl.ui < 0 ? "bg-shield-soft text-shield" : "bg-burn-soft text-burn")}>
          {pnl.ui < 0 ? <RefundIcon className="size-4 shrink-0" /> : <BurnIcon className="size-4 shrink-0" />}
          {pnl.ui < 0 ? (
            <span>
              This sale realizes a <b className="num">{usd(Math.abs(pnl.usd))}</b> loss. Insurance refunds it 100% to your wallet.
            </span>
          ) : (
            <span>
              This sale takes <b className="num">{usd(pnl.usd)}</b> profit. It&apos;s added to the pot the Equalizer buys back and burns.
            </span>
          )}
        </div>
      )}

      <Button
        variant={!address ? "primary" : side === "buy" ? "up" : "down"}
        size="lg"
        className="w-full mt-4"
        disabled={!!address && (busy || raw <= 0n || over || !!qErr)}
        onClick={submit}
      >
        {!address ? "Connect wallet" : over ? `Not enough ${sym}` : busy ? "Working…" : side === "buy" ? `Buy $${c.symbol}` : `Sell $${c.symbol}`}
      </Button>
      {qErr && raw > 0n && <div className="mt-2 text-xs text-down">{(qErr as Error).message}</div>}
      <TxStatus state={state} className="mt-3" />

      <div className="mt-4 pt-3.5 border-t border-line flex items-center justify-between text-[11px] text-faint">
        <span>3% fee per trade</span>
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1"><BurnIcon className="size-3 text-burn" /> 50% Equalizer</span>
          <span className="inline-flex items-center gap-1"><RefundIcon className="size-3 text-shield" /> 50% Insurance</span>
        </span>
      </div>
    </div>
  );
}
