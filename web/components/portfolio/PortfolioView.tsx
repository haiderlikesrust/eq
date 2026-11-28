"use client";

import clsx from "clsx";
import { Bell, CheckCircle2, Clock3, PieChart, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CoinAvatar } from "@/components/CoinAvatar";
import { QuoteChip } from "@/components/QuoteChip";
import { Badge, Button, Empty, Progress, Segmented, Skeleton } from "@/components/ui";
import { useWalletModal } from "@/components/wallet/WalletModal";
import { useClaims, useNotifications, usePositions, useWalletPayouts } from "@/lib/api";
import { ago, amount, usd } from "@/lib/format";
import { useAddress } from "@/lib/wallet";
import { BurnIcon, RefundIcon } from "@/components/icons";

function Connect() {
  const { open } = useWalletModal();
  return (
    <div className="surface p-8 sm:p-12 text-center relative overflow-hidden">
      <div className="absolute -top-24 left-1/2 -translate-x-1/2 size-72 rounded-full bg-shield/10 blur-3xl" />
      <div className="relative">
        <div className="mx-auto grid place-items-center size-12 rounded-2xl bg-shield-soft text-shield">
          <RefundIcon className="size-5" />
        </div>
        <h2 className="mt-5 text-xl font-medium tracking-tight">Connect to see your refunds</h2>
        <p className="mt-2 text-sm text-muted max-w-md mx-auto">
          Every loss you realize on an Equalize coin is insured. Refunds are sent to your wallet automatically: nothing to claim. This page shows
          what&apos;s been paid and what&apos;s still queued.
        </p>
        <Button variant="primary" size="lg" className="mt-6" onClick={open}>
          <Wallet className="size-4" /> Connect wallet
        </Button>
      </div>
    </div>
  );
}

export function PortfolioView() {
  const address = useAddress();
  const claims = useClaims(address);
  const positions = usePositions(address);
  const payouts = useWalletPayouts(address);
  const notes = useNotifications(address);
  const [tab, setTab] = useState<"refunds" | "positions" | "history">("refunds");

  if (!address) return <Connect />;

  const c = claims.data ?? [];
  const lossUsd = c.reduce((s, x) => s + x.loss.usd, 0);
  const paidUsd = c.reduce((s, x) => s + x.paid.usd, 0);
  const owedUsd = c.reduce((s, x) => s + x.owed.usd, 0);
  const openValue = (positions.data ?? []).reduce((s, p) => s + p.valueUsd, 0);
  const queued = c.filter((x) => x.owed.ui > 0);

  return (
    <div className="space-y-6">
      <div className="rounded-[20px] border border-line bg-line grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden">
        {[
          { label: "Losses insured", value: usd(lossUsd), sub: `${c.length} coin${c.length === 1 ? "" : "s"}`, tone: "" },
          { label: "Refunded", value: usd(paidUsd), sub: lossUsd > 0 ? `${Math.round((paidUsd / lossUsd) * 100)}% of losses` : "—", tone: "text-shield" },
          { label: "Still queued", value: usd(owedUsd), sub: queued.length ? `${queued.length} claim${queued.length === 1 ? "" : "s"} waiting` : "nothing waiting", tone: owedUsd > 0 ? "text-gold" : "" },
          { label: "Open positions", value: usd(openValue), sub: `${(positions.data ?? []).filter((p) => p.tokens > 0).length} coins`, tone: "" },
        ].map((s) => (
          <div key={s.label} className="bg-elev p-4 sm:p-5">
            <div className="eyebrow">{s.label}</div>
            {claims.isLoading ? <Skeleton className="h-7 w-24 mt-1.5" /> : <div className={clsx("num text-2xl font-medium tracking-tight mt-1.5", s.tone)}>{s.value}</div>}
            <div className="text-xs text-faint mt-1">{s.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
        <div className="surface overflow-hidden">
          <div className="flex items-center justify-between gap-3 p-3 border-b border-line">
            <Segmented
              size="sm"
              value={tab}
              onChange={setTab}
              options={[
                { value: "refunds", label: "Refunds" },
                { value: "positions", label: "Positions" },
                { value: "history", label: "Payouts" },
              ]}
            />
            <span className="text-[11px] text-faint hidden sm:block">Sent automatically · nothing to claim</span>
          </div>

          {tab === "refunds" &&
            (c.length ? (
              <div className="divide-y divide-line">
                {c.map((x) => {
                  const full = x.owed.ui <= 0;
                  return (
                    <Link key={x.coin} href={`/coin/${x.coin}`} className="block p-4 hover:bg-white/[0.015]">
                      <div className="flex items-center gap-3">
                        <CoinAvatar mint={x.coin} symbol={x.symbol} image={x.image} size={36} rounded="xl" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium truncate">{x.name}</span>
                            <QuoteChip logo={x.quote.logo} symbol={x.quote.symbol} />
                          </div>
                          <div className="text-xs text-faint mt-0.5">
                            {full ? `Paid in full ${x.lastPaidAt ? `${ago(x.lastPaidAt)} ago` : ""}` : `#${x.queuePosition} in the $${x.symbol} queue · pool holds ${amount(x.poolUi)} ${x.quote.symbol}`}
                          </div>
                        </div>
                        {full ? (
                          <Badge tone="up"><CheckCircle2 className="size-3" /> Refunded</Badge>
                        ) : x.paid.ui > 0 ? (
                          <Badge tone="gold"><Clock3 className="size-3" /> Partially refunded</Badge>
                        ) : (
                          <Badge tone="shield"><Clock3 className="size-3" /> Queued</Badge>
                        )}
                      </div>
                      <Progress value={x.loss.ui > 0 ? x.paid.ui / x.loss.ui : 1} tone="shield" height={5} className="mt-3.5" />
                      <div className="mt-2 grid grid-cols-3 text-xs num">
                        <span className="text-faint">Loss <span className="text-down">{amount(x.loss.ui)} {x.quote.symbol}</span></span>
                        <span className="text-faint text-center">Refunded <span className="text-shield">{amount(x.paid.ui)}</span></span>
                        <span className="text-faint text-right">Queued <span className={full ? "text-muted" : "text-gold"}>{amount(x.owed.ui)}</span></span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <Empty icon={<RefundIcon className="size-4" />} title="No insured losses" body="If you sell a coin for less than you paid, the difference shows up here and is refunded from that coin's insurance pool." />
            ))}

          {tab === "positions" &&
            (positions.data?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-line">
                      {["Coin", "Holding", "Value", "Unrealized", "Realized"].map((h, i) => (
                        <th key={h} className={clsx("eyebrow font-medium py-2.5 px-4", i ? "text-right" : "text-left")}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {positions.data.map((p) => (
                      <tr key={p.coin} className="border-b border-line last:border-0 hover:bg-white/[0.015]">
                        <td className="py-3 px-4">
                          <Link href={`/coin/${p.coin}`} className="flex items-center gap-2.5">
                            <CoinAvatar mint={p.coin} symbol={p.symbol} image={p.image} size={28} />
                            <span className="font-medium">${p.symbol}</span>
                          </Link>
                        </td>
                        <td className="py-3 px-4 text-right num text-muted">{amount(p.tokens)}</td>
                        <td className="py-3 px-4 text-right num">{usd(p.valueUsd)}</td>
                        <td className={clsx("py-3 px-4 text-right num", p.unrealizedUsd >= 0 ? "text-up" : "text-down")}>{p.tokens > 0 ? `${p.unrealizedUsd >= 0 ? "+" : ""}${usd(p.unrealizedUsd)}` : "—"}</td>
                        <td className={clsx("py-3 px-4 text-right num", p.realizedUsd >= 0 ? "text-up" : "text-down")}>
                          <span className="inline-flex items-center gap-1">
                            {p.realizedUsd >= 0 ? "+" : ""}
                            {usd(p.realizedUsd)}
                            {p.realizedUsd < 0 ? <RefundIcon className="size-3 text-shield" /> : p.realizedUsd > 0 ? <BurnIcon className="size-3 text-burn" /> : null}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty icon={<PieChart className="size-4" />} title="No positions yet" body="Coins you buy show up here." action={<Link href="/" className="text-xs text-muted hover:text-fg">Explore coins →</Link>} />
            ))}

          {tab === "history" &&
            (payouts.data?.length ? (
              <div className="divide-y divide-line">
                {payouts.data.map((p) => (
                  <Link key={p.id} href={`/coin/${p.coin}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.015]">
                    <CoinAvatar mint={p.coin} symbol={p.symbol ?? ""} image={p.image} size={28} />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px]">
                        <span className="num text-shield">+{amount(p.amountUi)} {p.quoteSymbol}</span> <span className="text-faint">on ${p.symbol}</span>
                      </div>
                      <div className="text-xs text-faint">{p.full ? "Final payment, loss fully covered" : `Partial: ${amount(p.remainingUi)} ${p.quoteSymbol} still queued`}</div>
                    </div>
                    <span className="text-xs text-faint">{ago(p.ts)}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <Empty title="No payouts yet" body="Refunds you receive are listed here." />
            ))}
        </div>

        <div className="surface overflow-hidden">
          <div className="flex items-center gap-2 px-4 h-12 border-b border-line">
            <Bell className="size-4 text-faint" />
            <span className="text-sm font-medium">Updates</span>
          </div>
          <div className="max-h-[560px] overflow-y-auto">
            {notes.data?.length ? (
              notes.data.map((n) => (
                <Link key={n.id} href={`/coin/${n.coin}`} className="block px-4 py-3 border-b border-line last:border-0 hover:bg-white/[0.015]">
                  <div className="flex items-center gap-2">
                    {n.kind === "refund_full" ? <CheckCircle2 className="size-3.5 text-shield" /> : n.kind === "refund_partial" ? <Clock3 className="size-3.5 text-gold" /> : <RefundIcon className="size-3.5 text-shield" />}
                    <span className="text-[13px] font-medium truncate">{n.title}</span>
                    <span className="ml-auto text-[11px] text-faint">{ago(n.ts)}</span>
                  </div>
                  <div className="text-xs text-muted mt-1 leading-relaxed">{n.body}</div>
                </Link>
              ))
            ) : (
              <Empty icon={<Bell className="size-4" />} title="Nothing yet" body="Refund updates for your wallet appear here." />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
