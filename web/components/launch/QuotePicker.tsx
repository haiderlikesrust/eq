"use client";

import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronDown, Loader2, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { isSolanaAddress, quoteCategories, type Quote, type QuoteCategory } from "@eq/shared";
import { QuoteLogo } from "@/components/QuoteChip";
import { Button } from "@/components/ui";
import { client, useQuotes } from "@/lib/api";
import { usd } from "@/lib/format";

const CATS: ("all" | QuoteCategory)[] = ["all", "solana", "currency", "xstock", "backpack", "prestock", "tessera", "custom"];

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
          <span className="block text-[11px] text-faint truncate">{current ? `${current.name} · ${quoteCategories[current.category]}` : "SOL, stablecoins, stocks or any token"}</span>
        </span>
        {current && <span className="num text-xs text-faint">{usd(current.usd, { cents: true })}</span>}
        <ChevronDown className="size-4 text-faint" />
      </button>
      {open && <PickerModal quotes={quotes ?? []} value={value} onClose={() => setOpen(false)} onPick={(q) => { onChange(q); setOpen(false); }} />}
    </>
  );
}

function PickerModal({ quotes, value, onClose, onPick }: { quotes: Quote[]; value: string; onClose: () => void; onPick: (q: Quote) => void }) {
  const [cat, setCat] = useState<(typeof CATS)[number]>("all");
  const [q, setQ] = useState("");
  const [custom, setCustom] = useState("");
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState("");
  const qc = useQueryClient();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return quotes.filter((x) => x.available && (cat === "all" || x.category === cat) && (!s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s) || x.mint === q.trim()));
  }, [quotes, cat, q]);
  const counts = useMemo(() => {
    const m: Record<string, number> = { all: quotes.length };
    for (const x of quotes) m[x.category] = (m[x.category] ?? 0) + 1;
    return m;
  }, [quotes]);

  const addCustom = async () => {
    setErr("");
    if (!isSolanaAddress(custom.trim())) return setErr("Paste a token mint address.");
    setAdding(true);
    try {
      const r = await client.customQuote(custom.trim());
      const fresh = await qc.fetchQuery({ queryKey: ["quotes"], queryFn: client.quotes, staleTime: 0 });
      const found = fresh.find((x) => x.mint === r.mint);
      if (found) onPick(found);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center p-4" role="dialog" aria-modal>
      <button aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-[560px] surface shadow-2xl shadow-black/60 animate-fade-up flex flex-col max-h-[min(720px,calc(100dvh-32px))]">
        <div className="p-4 pb-3 border-b border-line">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[15px] font-medium">Pair your coin with</div>
              <div className="text-xs text-faint mt-0.5">Same $2.5K start and $30K graduation, whatever the pair.</div>
            </div>
            <button onClick={onClose} className="grid place-items-center size-8 rounded-lg text-faint hover:text-fg hover:bg-white/5">
              <X className="size-4" />
            </button>
          </div>
          <div className="relative mt-3">
            <Search className="size-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SOL, USDC, NVDA, OPENAI…" className="w-full h-10 pl-9 pr-3 rounded-xl bg-sunk border border-line text-[13px] placeholder:text-faint outline-none focus:border-line-strong" />
          </div>
          <div className="flex gap-1 mt-3 overflow-x-auto no-scrollbar">
            {CATS.map((c) => (
              <button key={c} onClick={() => setCat(c)} className={clsx("h-7 px-2.5 rounded-lg text-xs whitespace-nowrap transition-colors", cat === c ? "bg-elev-3 text-fg" : "text-faint hover:text-muted")}>
                {c === "all" ? "All" : quoteCategories[c]}
                <span className="ml-1 text-faint num">{counts[c] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {list.map((x) => (
            <button
              key={x.mint}
              onClick={() => onPick(x)}
              className={clsx("w-full flex items-center gap-3 h-12 px-2.5 rounded-xl text-left transition-colors", x.mint === value ? "bg-white/[0.06]" : "hover:bg-white/[0.03]")}
            >
              <QuoteLogo logo={x.logo} symbol={x.symbol} size={28} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium">{x.symbol}</span>
                <span className="block text-[11px] text-faint truncate">{x.name}</span>
              </span>
              <span className="text-[11px] text-faint">{quoteCategories[x.category]}</span>
              <span className="num text-xs text-muted w-20 text-right">{usd(x.usd, { cents: true })}</span>
            </button>
          ))}
          {!list.length && <div className="text-center text-sm text-faint py-10">Nothing matches. Paste its mint below to pair with any token.</div>}
        </div>
        <div className="p-3 border-t border-line">
          <div className="text-xs text-faint mb-2">Any other token: paste its mint. Meteora&apos;s rules apply (no freeze authority, plain SPL or approved Token-2022).</div>
          <div className="flex gap-2">
            <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Token mint address" className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-sunk border border-line text-[13px] font-mono placeholder:font-sans placeholder:text-faint outline-none focus:border-line-strong" />
            <Button size="md" onClick={addCustom} disabled={adding}>
              {adding ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Add pair
            </Button>
          </div>
          {err && <div className="text-xs text-down mt-2">{err}</div>}
        </div>
      </div>
    </div>
  );
}
