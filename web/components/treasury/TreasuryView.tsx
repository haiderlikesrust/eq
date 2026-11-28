"use client";

import { ArrowUpRight, Vault } from "lucide-react";
import Link from "next/link";
import { explorer } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { CoinAvatar } from "@/components/CoinAvatar";
import { CopyAddress } from "@/components/Copy";
import { QuoteChip } from "@/components/QuoteChip";
import { Skeleton } from "@/components/ui";
import { useBurns, useCoins, usePayouts, useStats } from "@/lib/api";
import { ago, amount, short, usd } from "@/lib/format";
import { BurnIcon, RefundIcon } from "@/components/icons";

/** The one treasury wallet: every pool's fee claimer, the Equalizer's buyer and the insurance payer. */
export function TreasuryView() {
  const { treasury, cluster, demo } = useRuntime();
  const { data: s } = useStats();
  const { data: coins } = useCoins({ sort: "volume", limit: 200 });
  const { data: burns } = useBurns();
  const { data: payouts } = usePayouts();
  const ex = explorer(cluster);

  return (
    <div className="space-y-6">
      <div className="surface p-5 sm:p-6 flex flex-col md:flex-row md:items-center gap-5 justify-between relative overflow-hidden">
        <div className="absolute inset-0 hairline-grid opacity-30" />
        <div className="relative flex items-center gap-4">
          <div className="grid place-items-center size-12 rounded-2xl bg-white/[0.05]">
            <Vault className="size-5" />
          </div>
          <div>
            <div className="eyebrow">Treasury wallet</div>
            <div className="mt-1 flex items-center gap-3 flex-wrap">
              {treasury ? <CopyAddress value={treasury} chars={8} className="text-sm text-fg" /> : <Skeleton className="h-5 w-72" />}
              {!demo && treasury && (
                <a href={ex.address(treasury)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-faint hover:text-fg">
                  Solscan <ArrowUpRight className="size-3" />
                </a>
              )}
            </div>
            <div className="text-xs text-faint mt-1 max-w-xl">
              One wallet claims the fees of every pool, runs every coin&apos;s Equalizer and pays every refund. Each coin&apos;s money is accounted
              separately in its own quote token.
            </div>
          </div>
        </div>
        <div className="relative grid grid-cols-2 gap-6">
          <div>
            <div className="eyebrow">Fees collected</div>
            <div className="num text-2xl font-medium mt-1">{s ? usd(s.feesUsd) : "—"}</div>
          </div>
          <div>
            <div className="eyebrow">Graduated</div>
            <div className="num text-2xl font-medium mt-1">{s ? `${s.graduated} / ${s.coins}` : "—"}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="surface p-5 relative overflow-hidden">
          <div className="absolute -top-20 -right-16 size-48 rounded-full bg-burn/[0.07] blur-3xl" />
          <div className="flex items-center gap-2.5">
            <div className="grid place-items-center size-8 rounded-lg bg-burn-soft text-burn"><BurnIcon className="size-4" /></div>
            <div className="text-[15px] font-medium">Equalizer, all coins</div>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-4">
            <div><div className="eyebrow">Spent on buybacks</div><div className="num text-xl font-medium mt-1 text-burn">{s ? usd(s.burnedUsd) : "—"}</div></div>
            <div><div className="eyebrow">Pots left</div><div className="num text-xl font-medium mt-1">{s ? usd(s.potUsd) : "—"}</div></div>
            <div><div className="eyebrow">Reserve</div><div className="num text-xl font-medium mt-1">{s ? usd(s.reserveUsd) : "—"}</div></div>
          </div>
        </div>
        <div className="surface p-5 relative overflow-hidden">
          <div className="absolute -top-20 -right-16 size-48 rounded-full bg-shield/[0.07] blur-3xl" />
          <div className="flex items-center gap-2.5">
            <div className="grid place-items-center size-8 rounded-lg bg-shield-soft text-shield"><RefundIcon className="size-4" /></div>
            <div className="text-[15px] font-medium">Insurance, all coins</div>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-4">
            <div><div className="eyebrow">Refunded</div><div className="num text-xl font-medium mt-1 text-shield">{s ? usd(s.insurancePaidUsd) : "—"}</div></div>
            <div><div className="eyebrow">In pools</div><div className="num text-xl font-medium mt-1">{s ? usd(s.insurancePoolUsd) : "—"}</div></div>
            <div><div className="eyebrow">Queued</div><div className="num text-xl font-medium mt-1">{s ? usd(s.owedUsd) : "—"}</div></div>
          </div>
        </div>
      </div>

      <div className="surface overflow-hidden">
        <div className="px-4 h-12 flex items-center border-b border-line text-sm font-medium">Per coin</div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line">
                {["Coin", "Volume", "Pot left", "Burned", "Insurance pool", "Queued"].map((h, i) => (
                  <th key={h} className={`eyebrow font-medium py-2.5 px-4 ${i ? "text-right" : "text-left"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(coins ?? []).map((c) => (
                <tr key={c.mint} className="border-b border-line last:border-0 hover:bg-white/[0.015]">
                  <td className="py-3 px-4">
                    <Link href={`/coin/${c.mint}`} className="flex items-center gap-2.5">
                      <CoinAvatar mint={c.mint} symbol={c.symbol} image={c.image} size={26} />
                      <span className="font-medium">${c.symbol}</span>
                      <QuoteChip logo={c.quote.logo} symbol={c.quote.symbol} />
                    </Link>
                  </td>
                  <td className="py-3 px-4 text-right num text-muted">{usd(c.volumeUsd)}</td>
                  <td className="py-3 px-4 text-right num text-burn">{usd(c.potUsd)}</td>
                  <td className="py-3 px-4 text-right num">{c.burnedPct.toFixed(2)}%</td>
                  <td className="py-3 px-4 text-right num text-shield">{usd(c.insuranceUsd)}</td>
                  <td className="py-3 px-4 text-right num text-muted">{usd(c.owedUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="surface overflow-hidden">
          <div className="px-4 h-12 flex items-center gap-2 border-b border-line text-sm font-medium"><BurnIcon className="size-4 text-burn" /> Latest buybacks</div>
          <div className="divide-y divide-line max-h-[420px] overflow-y-auto">
            {(burns ?? []).map((b) => (
              <Link key={b.id} href={`/coin/${b.coin}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.015] text-[13px]">
                <CoinAvatar mint={b.coin} symbol={b.symbol ?? ""} image={b.image} size={24} />
                <span className="flex-1 min-w-0 truncate">
                  <span className="num">{usd(b.spentUsd)}</span> <span className="text-faint">→ burned</span> <span className="num text-burn">{amount(b.tokens)}</span> <span className="text-faint">${b.symbol}</span>
                </span>
                <span className="text-xs text-faint">{ago(b.ts)}</span>
              </Link>
            ))}
          </div>
        </div>
        <div className="surface overflow-hidden">
          <div className="px-4 h-12 flex items-center gap-2 border-b border-line text-sm font-medium"><RefundIcon className="size-4 text-shield" /> Latest refunds</div>
          <div className="divide-y divide-line max-h-[420px] overflow-y-auto">
            {(payouts ?? []).map((p) => (
              <Link key={p.id} href={`/coin/${p.coin}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.015] text-[13px]">
                <CoinAvatar mint={p.coin} symbol={p.symbol ?? ""} image={p.image} size={24} />
                <span className="flex-1 min-w-0 truncate">
                  <span className="num text-shield">{amount(p.amountUi)} {p.quoteSymbol}</span> <span className="text-faint">to</span> <span className="font-mono text-xs">{short(p.wallet)}</span>
                  {!p.full && <span className="text-gold text-xs"> · partial</span>}
                </span>
                <span className="text-xs text-faint">{ago(p.ts)}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
