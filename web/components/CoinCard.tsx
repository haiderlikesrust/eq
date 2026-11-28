"use client";

import { GraduationCap } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import type { CoinSummary } from "@eq/shared";
import { ago, usd } from "@/lib/format";
import { CoinAvatar } from "./CoinAvatar";
import { QuoteChip } from "./QuoteChip";
import { Sparkline } from "./Sparkline";
import { Change, Progress } from "./ui";
import { BurnIcon, RefundIcon } from "@/components/icons";

/** A coin in the explorer grid, with a subtle 3D tilt that follows the cursor. */
export function CoinCard({ c }: { c: CoinSummary }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const glare = useRef<HTMLDivElement>(null);
  return (
    <Link
      ref={ref}
      href={`/coin/${c.mint}`}
      className="tilt group relative block surface p-4 hover:border-line-strong hover:bg-elev-2 [perspective:800px]"
      onMouseMove={(e) => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        el.style.transform = `perspective(900px) rotateX(${(0.5 - y) * 5}deg) rotateY(${(x - 0.5) * 7}deg) translateY(-2px)`;
        if (glare.current) glare.current.style.background = `radial-gradient(400px circle at ${x * 100}% ${y * 100}%, rgba(255,255,255,0.06), transparent 40%)`;
      }}
      onMouseLeave={() => {
        if (ref.current) ref.current.style.transform = "";
        if (glare.current) glare.current.style.background = "";
      }}
    >
      <div ref={glare} className="pointer-events-none absolute inset-0 rounded-[20px]" />
      <div className="flex items-start gap-3">
        <CoinAvatar mint={c.mint} symbol={c.symbol} image={c.image} size={44} rounded="xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-medium truncate">{c.name}</span>
          </div>
          <div className="flex items-center gap-2 mt-0.5 text-xs text-faint">
            <span className="text-muted">${c.symbol}</span>
            <span>·</span>
            <span>{ago(c.createdAt)}</span>
          </div>
        </div>
        <QuoteChip logo={c.quote.logo} symbol={c.quote.symbol} />
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-[11px] text-faint">Market cap</div>
          <div className="num text-lg font-medium tracking-tight leading-tight">{usd(c.mcapUsd)}</div>
          <Change value={c.change24h} />
        </div>
        <Sparkline data={c.spark} width={110} height={38} />
      </div>

      <div className="mt-3.5">
        {c.graduated ? (
          <div className="flex items-center gap-1.5 h-[18px] text-[11px] text-gold">
            <GraduationCap className="size-3.5" /> Graduated · trading on DAMM v2
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <Progress value={c.progress} tone="fg" height={4} className="flex-1" />
            <span className="num text-[11px] text-faint w-9 text-right">{Math.round(c.progress * 100)}%</span>
          </div>
        )}
      </div>

      <div className="mt-3.5 pt-3.5 border-t border-line grid grid-cols-2 gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0" title="Profit taken out that the Equalizer is still buying back">
          <BurnIcon className="size-3.5 text-burn shrink-0" />
          <span className="text-faint">Pot</span>
          <span className="num text-muted truncate">{usd(c.potUsd)}</span>
        </div>
        <div className="flex items-center gap-1.5 min-w-0 justify-end" title="Insurance pool / refunds queued">
          <RefundIcon className="size-3.5 text-shield shrink-0" />
          <span className="num text-muted truncate">{usd(c.insuranceUsd)}</span>
          {c.owedUsd > 0.5 && <span className="num text-faint truncate">· {usd(c.owedUsd)} owed</span>}
        </div>
      </div>
    </Link>
  );
}

export function CoinCardSkeleton() {
  return (
    <div className="surface p-4">
      <div className="flex gap-3">
        <div className="size-11 rounded-xl skeleton" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-28 skeleton" />
          <div className="h-3 w-16 skeleton" />
        </div>
      </div>
      <div className="h-10 mt-4 skeleton" />
      <div className="h-1 mt-4 skeleton" />
      <div className="h-4 mt-4 skeleton" />
    </div>
  );
}
