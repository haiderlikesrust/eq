"use client";

import clsx from "clsx";
import { ChevronDown, GraduationCap, ImagePlus, Rocket, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { NATIVE_MINT, type Quote } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { CoinAvatar } from "@/components/CoinAvatar";
import { QuoteChip } from "@/components/QuoteChip";
import { TxStatus } from "@/components/TxStatus";
import { Button, Field, Input, Progress } from "@/components/ui";
import { useWalletModal } from "@/components/wallet/WalletModal";
import { client, useBalances, useQuotes } from "@/lib/api";
import { amount, compact, fromRaw, toRaw, usd } from "@/lib/format";
import { useTx } from "@/lib/tx";
import { useAddress } from "@/lib/wallet";
import { QuotePicker } from "./QuotePicker";
import { BurnIcon, RefundIcon } from "@/components/icons";

export function LaunchForm() {
  const router = useRouter();
  const address = useAddress();
  const { open } = useWalletModal();
  const { startMcapUsd, graduationMcapUsd, demo } = useRuntime();
  const { data: quotes } = useQuotes();
  const { data: bal } = useBalances(address);
  const { run, state, busy } = useTx();

  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [links, setLinks] = useState({ website: "", twitter: "", telegram: "" });
  const [showLinks, setShowLinks] = useState(false);
  const [quote, setQuote] = useState<string>(NATIVE_MINT);
  const [firstBuy, setFirstBuy] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const q: Quote | undefined = quotes?.find((x) => x.mint === quote);
  const qDec = q?.decimals ?? 9;
  const buyRaw = toRaw(firstBuy, qDec);
  const qBal = BigInt(quote === NATIVE_MINT ? (bal?.sol ?? "0") : (bal?.tokens[quote] ?? "0"));
  const seed = useMemo(() => `${symbol}${name}` || "equalize", [symbol, name]);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pickFile = (f?: File | null) => {
    setError("");
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) return setError("Use a PNG, JPG, WEBP or GIF.");
    if (f.size > 4 * 1024 * 1024) return setError("Images can be up to 4 MB.");
    setFile(f);
  };

  const valid = name.trim().length > 0 && /^[A-Z0-9]{1,10}$/.test(symbol) && !!q;
  const over = buyRaw > qBal;

  const submit = async () => {
    setError("");
    if (!address) return open();
    if (!valid) return setError("Give your coin a name and a ticker.");
    if (over) return setError(`Not enough ${q?.symbol} for that first buy.`);
    let image = "";
    if (file) {
      try {
        image = await client.upload(file);
      } catch (e) {
        return setError((e as Error).message);
      }
    }
    if (q?.category === "custom") {
      const setup = await run(`Setting up the ${q.symbol} pair`, () => client.pairSetup(address, quote));
      if (!setup) return;
    }
    const res = await run(`Launched $${symbol}`, () =>
      client.launch({ wallet: address, name: name.trim(), symbol, description: description.trim(), image, ...links, quote, initialBuy: buyRaw.toString() }),
    );
    if (res) setTimeout(() => router.push(`/coin/${res.res.mint}`), 600);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] gap-6 lg:gap-10 items-start">
      <div className="space-y-5">
        <div className="surface p-5 sm:p-6 space-y-5">
          <div className="flex gap-4 items-start">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                pickFile(e.dataTransfer.files[0]);
              }}
              className={clsx(
                "relative shrink-0 size-24 sm:size-28 rounded-2xl border border-dashed grid place-items-center overflow-hidden transition-colors",
                preview ? "border-line" : "border-line-strong hover:border-white/30 bg-sunk",
              )}
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="" className="absolute inset-0 size-full object-cover" />
              ) : (
                <span className="flex flex-col items-center gap-1.5 text-faint">
                  <ImagePlus className="size-5" />
                  <span className="text-[11px]">Image</span>
                </span>
              )}
              {preview && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFile(null);
                  }}
                  className="absolute top-1.5 right-1.5 grid place-items-center size-6 rounded-full bg-black/70 text-white"
                >
                  <X className="size-3.5" />
                </span>
              )}
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
            <div className="flex-1 grid sm:grid-cols-[1fr_140px] gap-3">
              <Field label="Name">
                <Input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="Even Steven" />
              </Field>
              <Field label="Ticker">
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint text-sm">$</span>
                  <Input value={symbol} maxLength={10} onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="EVEN" className="pl-7 uppercase" />
                </div>
              </Field>
            </div>
          </div>
          <Field label="Description" hint={`${description.length}/600`}>
            <textarea
              value={description}
              maxLength={600}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="What's the coin about?"
              className="w-full px-3.5 py-3 rounded-xl bg-sunk border border-line text-sm placeholder:text-faint outline-none focus:border-line-strong resize-none"
            />
          </Field>
          <div>
            <button type="button" onClick={() => setShowLinks((s) => !s)} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-fg">
              <ChevronDown className={clsx("size-4 transition-transform", showLinks && "rotate-180")} /> Links (optional)
            </button>
            {showLinks && (
              <div className="grid sm:grid-cols-3 gap-3 mt-3">
                <Input value={links.website} onChange={(e) => setLinks({ ...links, website: e.target.value })} placeholder="https://website" />
                <Input value={links.twitter} onChange={(e) => setLinks({ ...links, twitter: e.target.value })} placeholder="https://x.com/…" />
                <Input value={links.telegram} onChange={(e) => setLinks({ ...links, telegram: e.target.value })} placeholder="https://t.me/…" />
              </div>
            )}
          </div>
        </div>

        <div className="surface p-5 sm:p-6 space-y-5">
          <Field label="Pair" hint="Any quote asset">
            <QuotePicker value={quote} onChange={(x) => { setQuote(x.mint); setFirstBuy(""); }} />
          </Field>
          <Field label="First buy (optional)" hint={address && q ? `Balance ${amount(fromRaw(qBal, qDec))} ${q.symbol}` : undefined}>
            <div className="relative">
              <Input inputMode="decimal" value={firstBuy} onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setFirstBuy(e.target.value)} placeholder="0.0" className="pr-20 num" />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">{q?.symbol}</span>
            </div>
            <div className="mt-1.5 text-xs text-faint num">
              {buyRaw > 0n && q ? `≈ ${usd(fromRaw(buyRaw, qDec) * q.usd)} · bought in the launch transaction, before anyone else` : "Buying first, in the same transaction, protects you from snipers."}
            </div>
          </Field>
        </div>

        <div className="surface p-5 sm:p-6">
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="flex gap-3">
              <div className="grid place-items-center size-8 rounded-lg bg-white/[0.05] text-gold shrink-0"><GraduationCap className="size-4" /></div>
              <div>
                <div className="text-[13px] font-medium num">${compact(startMcapUsd)} → ${compact(graduationMcapUsd)}</div>
                <div className="text-xs text-faint mt-0.5 leading-relaxed">Meteora bonding curve, then a DAMM v2 pool with LP locked forever.</div>
              </div>
            </div>
            <div className="flex gap-3">
              <div className="grid place-items-center size-8 rounded-lg bg-burn-soft text-burn shrink-0"><BurnIcon className="size-4" /></div>
              <div>
                <div className="text-[13px] font-medium">Half the fee → Equalizer</div>
                <div className="text-xs text-faint mt-0.5 leading-relaxed">Buys back and burns the profit traders take out.</div>
              </div>
            </div>
            <div className="flex gap-3">
              <div className="grid place-items-center size-8 rounded-lg bg-shield-soft text-shield shrink-0"><RefundIcon className="size-4" /></div>
              <div>
                <div className="text-[13px] font-medium">Half the fee → Insurance</div>
                <div className="text-xs text-faint mt-0.5 leading-relaxed">Refunds your holders&apos; realized losses, 100%.</div>
              </div>
            </div>
          </div>
          <div className="mt-5 pt-5 border-t border-line flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
            <div className="text-xs text-faint leading-relaxed max-w-sm">
              3% per trade, 0% to you as the creator. {demo ? "Demo market: nothing is sent on-chain." : "You pay the network fee and pool rent (≈0.02 SOL)."}
            </div>
            <Button variant="primary" size="lg" onClick={submit} disabled={busy || (!!address && (!valid || over))} className="sm:min-w-44">
              <Rocket className="size-4" /> {!address ? "Connect to launch" : busy ? "Launching…" : `Launch $${symbol || "COIN"}`}
            </Button>
          </div>
          {error && <div className="mt-3 text-xs text-down">{error}</div>}
          <TxStatus state={state} className="mt-3" />
        </div>
      </div>

      <div className="lg:sticky lg:top-24">
        <div className="eyebrow mb-2">Preview</div>
        <div className="surface overflow-hidden">
          <div className="relative grid place-items-center py-12 border-b border-line">
            <div className="absolute inset-0 hairline-grid opacity-30" />
            <CoinAvatar mint={seed} symbol={symbol || "TICKER"} image={preview ?? undefined} size={120} className="relative" />
          </div>
          <div className="p-5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="text-lg font-semibold tracking-tight truncate">{name || "Your coin"}</div>
              <QuoteChip logo={q?.logo} symbol={q?.symbol ?? "SOL"} />
            </div>
            <div className="text-xs text-faint mt-0.5">${symbol || "TICKER"}</div>
            {description && <p className="text-[13px] text-muted mt-3 leading-relaxed line-clamp-3">{description}</p>}
            <div className="mt-5">
              <div className="flex justify-between text-xs text-faint num">
                <span>Starts at ${compact(startMcapUsd)}</span>
                <span>Graduates at ${compact(graduationMcapUsd)}</span>
              </div>
              <Progress value={0.02} tone="eq" height={5} className="mt-2" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
