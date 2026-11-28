"use client";

import { Skeleton } from "@/components/ui";
import { useStats } from "@/lib/api";
import { compact, usd } from "@/lib/format";

export function StatStrip() {
  const { data: s } = useStats();
  const items = [
    { label: "Bought back & burned", value: s && usd(s.burnedUsd), sub: s && `${compact(s.buybacks)} buybacks`, tone: "text-burn" },
    { label: "Profit pot left", value: s && usd(s.potUsd), sub: "still to equalize", tone: "text-fg" },
    { label: "Refunded to traders", value: s && usd(s.insurancePaidUsd), sub: s && `${compact(s.refunds)} refunds`, tone: "text-shield" },
    { label: "Refunds queued", value: s && usd(s.owedUsd), sub: "paid as pools refill", tone: "text-fg" },
    { label: "Volume", value: s && usd(s.volumeUsd), sub: s && `${compact(s.trades)} trades`, tone: "text-fg" },
    { label: "Coins", value: s && compact(s.coins), sub: s && `${s.graduated} graduated`, tone: "text-fg" },
  ];
  return (
    <section className="rounded-[20px] border border-line bg-line grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-px overflow-hidden">
      {items.map((it, i) => (
        <div key={it.label} className="p-4 sm:p-5 bg-elev">
          <div className="eyebrow">{it.label}</div>
          {it.value ? <div className={`num text-xl sm:text-2xl font-medium tracking-tight mt-1.5 ${it.tone}`}>{it.value}</div> : <Skeleton className="h-7 w-24 mt-1.5" />}
          <div className="text-xs text-faint mt-1 num">{it.sub ?? " "}</div>
        </div>
      ))}
    </section>
  );
}
