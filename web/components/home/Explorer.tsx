"use client";

import clsx from "clsx";
import { Check, ChevronDown, Search, SearchX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { quoteCategories } from "@eq/shared";
import { CoinCard, CoinCardSkeleton } from "@/components/CoinCard";
import { QuoteLogo } from "@/components/QuoteChip";
import { ButtonLink, Empty } from "@/components/ui";
import { useCoins, useQuotes } from "@/lib/api";

const TABS = [
  { value: "trending", label: "Trending" },
  { value: "new", label: "New" },
  { value: "graduating", label: "About to graduate" },
  { value: "graduated", label: "Graduated" },
  { value: "pot", label: "Biggest pots" },
  { value: "insurance", label: "Best insured" },
] as const;

function PairFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data: quotes } = useQuotes();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);
  const used = useMemo(() => (quotes ?? []).filter((q) => q.coins > 0).sort((a, b) => b.coins - a.coins), [quotes]);
  const current = used.find((q) => q.mint === value);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 h-10 pl-3 pr-2.5 rounded-xl border border-line bg-sunk text-[13px] text-muted hover:border-line-strong">
        {current ? <QuoteLogo logo={current.logo} symbol={current.symbol} size={16} /> : null}
        {current ? `${current.symbol} pairs` : "All pairs"}
        <ChevronDown className="size-3.5 text-faint" />
      </button>
      {open && (
        <div className="absolute right-0 sm:left-0 sm:right-auto mt-2 w-60 surface p-1.5 z-30 shadow-2xl shadow-black/60 animate-fade-up max-h-80 overflow-y-auto">
          {[{ mint: "", symbol: "All pairs", logo: "", coins: used.reduce((s, q) => s + q.coins, 0), category: "" }, ...used].map((q) => (
            <button
              key={q.mint || "all"}
              onClick={() => {
                onChange(q.mint);
                setOpen(false);
              }}
              className="w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[13px] text-muted hover:text-fg hover:bg-white/5"
            >
              {q.mint ? <QuoteLogo logo={q.logo} symbol={q.symbol} size={18} /> : <span className="size-[18px]" />}
              <span className="flex-1 text-left">{q.symbol}</span>
              {q.category && <span className="text-[10px] text-faint">{quoteCategories[q.category as keyof typeof quoteCategories]}</span>}
              <span className="num text-[11px] text-faint w-6 text-right">{q.coins}</span>
              {value === q.mint ? <Check className="size-3.5 text-fg" /> : <span className="size-3.5" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Explorer() {
  const [sort, setSort] = useState<(typeof TABS)[number]["value"]>("trending");
  const [quote, setQuote] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isLoading } = useCoins({ sort, quote: quote || undefined, q: query || undefined, limit: 60 });

  return (
    <section id="explore" className="scroll-mt-24">
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        <div className="flex gap-1 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 no-scrollbar">
          {TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => setSort(t.value)}
              className={clsx("h-9 px-3.5 rounded-xl text-[13px] font-medium whitespace-nowrap transition-colors", sort === t.value ? "bg-elev-3 text-fg" : "text-faint hover:text-muted")}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1 lg:w-64">
            <Search className="size-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, ticker or address"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-sunk border border-line text-[13px] placeholder:text-faint outline-none focus:border-line-strong"
            />
          </div>
          <PairFilter value={quote} onChange={setQuote} />
        </div>
      </div>

      <div className="mt-5 grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {isLoading && !data ? Array.from({ length: 8 }, (_, i) => <CoinCardSkeleton key={i} />) : data?.map((c) => <CoinCard key={c.mint} c={c} />)}
      </div>
      {data && !data.length && (
        <div className="surface mt-2">
          <Empty
            icon={<SearchX className="size-4" />}
            title={query ? "No coins match that search" : "No coins here yet"}
            body={sort === "graduated" ? "No coin has reached $30k yet." : "Be the first: launching takes a minute."}
            action={<ButtonLink href="/launch" variant="primary" size="sm">Launch a coin</ButtonLink>}
          />
        </div>
      )}
    </section>
  );
}
