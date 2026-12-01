"use client";

import clsx from "clsx";
import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Quote } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { QuoteLogo } from "@/components/QuoteChip";
import { useQuotes } from "@/lib/api";
import { usd } from "@/lib/format";

/** The pairs Montra lists: HYPE and the assets it has approved. Each opens and graduates where Montra sets it. */
export function QuotePicker({ value, onChange }: { value: string; onChange: (q: Quote) => void }) {
  const { data: quotes } = useQuotes();
  const [open, setOpen] = useState(false);
  const current = quotes?.find((q) => q.mint === value);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full flex items-center gap-3 h-12 px-3.5 rounded-xl bg-sunk border border-line hover:border-line-strong transition-colors text-left"
      >
        {current ? <QuoteLogo logo={current.logo} symbol={current.symbol} size={24} /> : <span className="size-6 rounded-full skeleton" />}
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium">{current?.symbol ?? "Pick a pair"}</span>
          <span className="block text-[11px] text-faint truncate">{current ? current.name : "HYPE or a listed asset"}</span>
        </span>
        {current && <span className="num text-xs text-faint">{usd(current.usd, { cents: true })}</span>}
        <ChevronDown className="size-4 text-faint" />
      </button>
      {open && <PickerModal quotes={quotes ?? []} value={value} onClose={() => setOpen(false)} onPick={(q) => { onChange(q); setOpen(false); }} />}
    </>
  );
}

function PickerModal({ quotes, value, onClose, onPick }: { quotes: Quote[]; value: string; onClose: () => void; onPick: (q: Quote) => void }) {
  const [q, setQ] = useState("");
  const { graduationMultiple } = useRuntime();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return quotes.filter((x) => x.available && (!s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s) || x.mint === s));
  }, [quotes, q]);

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center p-4" role="dialog" aria-modal>
      <button aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-[520px] surface shadow-2xl shadow-black/60 animate-fade-up flex flex-col max-h-[min(680px,calc(100dvh-32px))]">
        <div className="p-4 pb-3 border-b border-line">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[15px] font-medium">Pair your coin with</div>
              <div className="text-xs text-faint mt-0.5">Fees, burns and refunds are all paid in the pair you pick.</div>
            </div>
            <button onClick={onClose} className="grid place-items-center size-8 rounded-lg text-faint hover:text-fg hover:bg-white/5">
              <X className="size-4" />
            </button>
          </div>
          <div className="relative mt-3">
            <Search className="size-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search HYPE, NVDA, SPY…" className="w-full h-10 pl-9 pr-3 rounded-xl bg-sunk border border-line text-[13px] placeholder:text-faint outline-none focus:border-line-strong" />
          </div>
        </div>
        <div className="flex items-center justify-between px-4 pt-3 pb-1 text-[11px] text-faint">
          <span>Pair</span>
          <span>Opens at → graduates at</span>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5 pt-0">
          {list.map((x) => (
            <button
              key={x.mint}
              onClick={() => onPick(x)}
              className={clsx("w-full flex items-center gap-3 h-[52px] px-2.5 rounded-xl text-left transition-colors", x.mint === value ? "bg-white/[0.06]" : "hover:bg-white/[0.03]")}
            >
              <QuoteLogo logo={x.logo} symbol={x.symbol} size={28} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium">{x.symbol}</span>
                <span className="block text-[11px] text-faint truncate">
                  {x.name} · {usd(x.usd, { cents: true })}
                </span>
              </span>
              <span className="num text-xs text-muted text-right whitespace-nowrap">
                {usd(x.openingUsd)} → {usd(x.graduationUsd)}
              </span>
            </button>
          ))}
          {!list.length && <div className="text-center text-sm text-faint py-10">Nothing matches.</div>}
        </div>
        <div className="p-3.5 border-t border-line text-[11px] leading-relaxed text-faint">
          Montra lists the pairs and fixes where each one opens. Every coin graduates at {graduationMultiple.toFixed(1)}× its opening price, so the
          dollar figures move with the pair&apos;s price.
        </div>
      </div>
    </div>
  );
}
