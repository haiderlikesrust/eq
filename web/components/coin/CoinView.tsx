"use client";

import { ArrowUpRight, Globe, Send } from "lucide-react";
import { explorer } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { CoinAvatar } from "@/components/CoinAvatar";
import { CopyAddress } from "@/components/Copy";
import { QuoteChip } from "@/components/QuoteChip";
import { XLogo } from "@/components/XLogo";
import { Badge, ButtonLink, Change, Empty, Skeleton } from "@/components/ui";
import { useCoin, usePositions } from "@/lib/api";
import { ago, amount, usd } from "@/lib/format";
import { useAddress } from "@/lib/wallet";
import { ActivityTabs } from "./ActivityTabs";
import { BondingCard, EqualizerCard, InsuranceCard } from "./Mechanisms";
import { PriceChart } from "./PriceChart";
import { TradePanel } from "./TradePanel";

function PositionStrip({ mint }: { mint: string }) {
  const address = useAddress();
  const { data } = usePositions(address);
  const p = data?.find((x) => x.coin === mint);
  if (!p || (p.tokens <= 0 && Math.abs(p.realizedUsd) < 0.01)) return null;
  return (
    <div className="surface p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
      <div>
        <div className="eyebrow">You hold</div>
        <div className="num mt-1 font-medium">{amount(p.tokens)} <span className="text-faint text-xs">${p.symbol}</span></div>
      </div>
      <div>
        <div className="eyebrow">Value</div>
        <div className="num mt-1 font-medium">{usd(p.valueUsd)}</div>
      </div>
      <div>
        <div className="eyebrow">Unrealized</div>
        <div className={`num mt-1 font-medium ${p.unrealizedUsd >= 0 ? "text-up" : "text-down"}`}>{p.unrealizedUsd >= 0 ? "+" : ""}{usd(p.unrealizedUsd)}</div>
      </div>
      <div>
        <div className="eyebrow">Realized</div>
        <div className={`num mt-1 font-medium ${p.realizedUsd >= 0 ? "text-up" : "text-down"}`}>{p.realizedUsd >= 0 ? "+" : ""}{usd(p.realizedUsd)}</div>
      </div>
    </div>
  );
}

export function CoinView({ mint }: { mint: string }) {
  const { data: c, isLoading, error } = useCoin(mint);
  const { cluster, demo } = useRuntime();

  if (error)
    return (
      <div className="surface mt-10">
        <Empty title="Coin not found" body="It may still be indexing if it was just launched. Try again in a few seconds." action={<ButtonLink href="/" size="sm">Back to explore</ButtonLink>} />
      </div>
    );
  if (isLoading || !c)
    return (
      <div className="pt-8 grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-4">
        <Skeleton className="h-[480px]" />
        <Skeleton className="h-[480px]" />
      </div>
    );

  const ex = explorer(cluster);
  return (
    <div className="pt-6 sm:pt-8 pb-8 animate-fade-up">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <CoinAvatar mint={c.mint} symbol={c.symbol} image={c.image} size={64} rounded="xl" />
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight truncate">{c.name}</h1>
              <span className="text-muted text-lg">${c.symbol}</span>
              <QuoteChip logo={c.quote.logo} symbol={c.quote.symbol} size="md" />
              {c.graduated && <Badge tone="gold">Graduated</Badge>}
            </div>
            <div className="flex items-center gap-3 mt-1.5 flex-wrap text-xs text-faint">
              <CopyAddress value={c.mint} />
              <span>·</span>
              <span>by <span className="font-mono text-muted">{c.creator.slice(0, 4)}…{c.creator.slice(-4)}</span></span>
              <span>·</span>
              <span>{ago(c.createdAt)} ago</span>
              {c.website && <a href={c.website} target="_blank" rel="noreferrer" className="hover:text-fg"><Globe className="size-3.5" /></a>}
              {c.twitter && <a href={c.twitter} target="_blank" rel="noreferrer" className="hover:text-fg"><XLogo className="size-3" /></a>}
              {c.telegram && <a href={c.telegram} target="_blank" rel="noreferrer" className="hover:text-fg"><Send className="size-3.5" /></a>}
              {!demo && (
                <a href={ex.token(c.mint)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-fg">
                  Solscan <ArrowUpRight className="size-3" />
                </a>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-6 sm:gap-8">
          <div>
            <div className="eyebrow">Market cap</div>
            <div className="num text-2xl font-medium tracking-tight mt-0.5">{usd(c.mcapUsd)}</div>
            <Change value={c.change24h} />
          </div>
          <div>
            <div className="eyebrow">24h volume</div>
            <div className="num text-2xl font-medium tracking-tight mt-0.5">{usd(c.volume24hUsd)}</div>
            <div className="text-xs text-faint num">{c.trades.toLocaleString()} trades</div>
          </div>
          <div className="hidden sm:block">
            <div className="eyebrow">Holders</div>
            <div className="num text-2xl font-medium tracking-tight mt-0.5">{c.holders}</div>
            <div className="text-xs text-faint num">{c.burnedPct.toFixed(2)}% burned</div>
          </div>
        </div>
      </div>
      {c.description && <p className="mt-4 text-sm text-muted max-w-2xl">{c.description}</p>}

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          <PriceChart mint={c.mint} supply={c.supply} />
          <PositionStrip mint={c.mint} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <EqualizerCard c={c} />
            <InsuranceCard c={c} />
          </div>
          <ActivityTabs c={c} />
        </div>
        <div className="space-y-4 lg:sticky lg:top-20">
          <TradePanel c={c} />
          <BondingCard c={c} />
        </div>
      </div>
    </div>
  );
}
