"use client";

import { Rocket } from "lucide-react";
import Link from "next/link";
import type { ActivityItem } from "@eq/shared";
import { CoinAvatar } from "@/components/CoinAvatar";
import { useActivity } from "@/lib/api";
import { amount, short, usd } from "@/lib/format";
import { BurnIcon, RefundIcon } from "@/components/icons";

function Item({ it }: { it: ActivityItem }) {
  if (it.type === "burn")
    return (
      <Link href={`/coin/${it.data.coin}`} className="inline-flex items-center gap-2 text-xs text-muted hover:text-fg">
        <BurnIcon className="size-3.5 text-burn" />
        Bought back <span className="num text-fg">{usd(it.data.spentUsd)}</span> of
        <CoinAvatar mint={it.data.coin} symbol={it.data.symbol ?? ""} image={it.data.image} size={16} />
        <span className="text-fg">${it.data.symbol}</span> and burned it
      </Link>
    );
  if (it.type === "payout")
    return (
      <Link href={`/coin/${it.data.coin}`} className="inline-flex items-center gap-2 text-xs text-muted hover:text-fg">
        <RefundIcon className="size-3.5 text-shield" />
        Refunded <span className="num text-fg">{amount(it.data.amountUi)} {it.data.quoteSymbol}</span> to <span className="font-mono">{short(it.data.wallet)}</span> on
        <span className="text-fg">${it.data.symbol}</span>
        {!it.data.full && <span className="text-gold">· partial</span>}
      </Link>
    );
  if (it.type === "launch")
    return (
      <Link href={`/coin/${it.data.mint}`} className="inline-flex items-center gap-2 text-xs text-muted hover:text-fg">
        <Rocket className="size-3.5 text-fg" /> New coin
        <CoinAvatar mint={it.data.mint} symbol={it.data.symbol} image={it.data.image} size={16} />
        <span className="text-fg">${it.data.symbol}</span> on {it.data.quoteSymbol}
      </Link>
    );
  const t = it.data;
  return (
    <Link href={`/coin/${t.coin}`} className="inline-flex items-center gap-2 text-xs text-muted hover:text-fg">
      <span className={t.side === "buy" ? "text-up" : "text-down"}>{t.kind === "buyback" ? "Buyback" : t.side === "buy" ? "Buy" : "Sell"}</span>
      <span className="num text-fg">{usd(t.usd)}</span>
      <CoinAvatar mint={t.coin} symbol={t.symbol ?? ""} image={t.image} size={16} />
      <span className="text-fg">${t.symbol}</span>
    </Link>
  );
}

export function LiveTicker() {
  const { data } = useActivity();
  if (!data?.length) return <div className="h-11" />;
  const items = data.filter((d) => d.type !== "trade" || d.data.usd >= 5).slice(0, 24);
  return (
    <div className="relative h-11 border-y border-line overflow-hidden fade-mask-x -mx-4 sm:mx-0">
      <div className="absolute inset-y-0 left-0 flex items-center gap-10 whitespace-nowrap animate-marquee hover:[animation-play-state:paused] w-max">
        {[...items, ...items].map((it, i) => (
          <Item key={`${it.type}-${i}`} it={it} />
        ))}
      </div>
    </div>
  );
}
