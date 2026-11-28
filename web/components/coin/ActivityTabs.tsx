"use client";

import clsx from "clsx";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { explorer, type CoinDetail } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { Badge, Empty } from "@/components/ui";
import { useBurns, useCoinClaims, useHolders, usePayouts, useTrades } from "@/lib/api";
import { ago, amount, short, usd } from "@/lib/format";
import { useAddress } from "@/lib/wallet";
import { BurnIcon, RefundIcon } from "@/components/icons";

type Tab = "trades" | "holders" | "buybacks" | "refunds" | "queue";

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th className={clsx("eyebrow font-medium py-2.5 px-3 first:pl-4 last:pr-4", right ? "text-right" : "text-left")}>{children}</th>;
}
function Td({ children, right, className }: { children: React.ReactNode; right?: boolean; className?: string }) {
  return <td className={clsx("py-2.5 px-3 first:pl-4 last:pr-4 whitespace-nowrap", right && "text-right", className)}>{children}</td>;
}

export function ActivityTabs({ c }: { c: CoinDetail }) {
  const [tab, setTab] = useState<Tab>("trades");
  const { cluster, demo, treasury } = useRuntime();
  const me = useAddress();
  const trades = useTrades(c.mint);
  const holders = useHolders(c.mint);
  const burns = useBurns(c.mint);
  const payouts = usePayouts(c.mint);
  const queue = useCoinClaims(c.mint);
  const ex = explorer(cluster);
  const txLink = (sig: string) =>
    demo ? null : (
      <a href={ex.tx(sig)} target="_blank" rel="noreferrer" className="text-faint hover:text-fg">
        <ArrowUpRight className="size-3.5" />
      </a>
    );
  const who = (w: string) => (
    <span className={clsx("font-mono text-xs", w === me ? "text-fg" : "text-muted")}>
      {w === treasury ? "Treasury" : w === c.creator ? `${short(w)} · dev` : short(w)}
      {w === me && " (you)"}
    </span>
  );

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "trades", label: "Trades" },
    { id: "holders", label: "Holders", count: c.holders },
    { id: "buybacks", label: "Buybacks", count: c.equalizer.buybacks },
    { id: "refunds", label: "Refunds", count: c.insurance.payouts },
    { id: "queue", label: "Refund queue", count: c.insurance.claimants },
  ];

  return (
    <div className="surface overflow-hidden">
      <div className="flex gap-1 px-2 pt-2 border-b border-line overflow-x-auto no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={clsx("relative h-10 px-3 text-[13px] font-medium whitespace-nowrap transition-colors", tab === t.id ? "text-fg" : "text-faint hover:text-muted")}
          >
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className="ml-1.5 num text-[11px] text-faint">{t.count.toLocaleString()}</span>}
            {tab === t.id && <span className="absolute left-3 right-3 -bottom-px h-px bg-fg" />}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
        {tab === "trades" &&
          (trades.data?.length ? (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-elev">
                <tr className="border-b border-line">
                  <Th>Time</Th>
                  <Th>Trader</Th>
                  <Th>Type</Th>
                  <Th right>{c.quote.symbol}</Th>
                  <Th right>{c.symbol}</Th>
                  <Th right>USD</Th>
                  <Th right>Realized</Th>
                  <Th right> </Th>
                </tr>
              </thead>
              <tbody>
                {trades.data.map((t) => (
                  <tr key={t.id} className="border-b border-line last:border-0 hover:bg-white/[0.015]">
                    <Td className="text-faint text-xs">{ago(t.ts)}</Td>
                    <Td>{who(t.wallet)}</Td>
                    <Td>
                      {t.kind === "buyback" ? (
                        <Badge tone="burn"><BurnIcon className="size-3" /> Buyback</Badge>
                      ) : (
                        <span className={t.side === "buy" ? "text-up" : "text-down"}>{t.side === "buy" ? "Buy" : "Sell"}</span>
                      )}
                    </Td>
                    <Td right className="num">{amount(t.quoteUi)}</Td>
                    <Td right className="num text-muted">{amount(t.tokenUi)}</Td>
                    <Td right className="num">{usd(t.usd)}</Td>
                    <Td right className="num">
                      {t.pnlUsd === null ? (
                        <span className="text-faint">—</span>
                      ) : t.pnlUsd < 0 ? (
                        <span className="inline-flex items-center gap-1 text-down">
                          {usd(t.pnlUsd)} <RefundIcon className="size-3 text-shield" />
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-up">
                          +{usd(t.pnlUsd)} <BurnIcon className="size-3 text-burn" />
                        </span>
                      )}
                    </Td>
                    <Td right>{txLink(t.tx)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty title="No trades yet" body="Be the first to buy." />
          ))}

        {tab === "holders" &&
          (holders.data?.length ? (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-elev">
                <tr className="border-b border-line">
                  <Th>#</Th>
                  <Th>Wallet</Th>
                  <Th right>{c.symbol}</Th>
                  <Th right>Share</Th>
                </tr>
              </thead>
              <tbody>
                {holders.data.map((h, i) => (
                  <tr key={h.wallet} className="border-b border-line last:border-0 hover:bg-white/[0.015]">
                    <Td className="text-faint num">{i + 1}</Td>
                    <Td>{who(h.wallet)}</Td>
                    <Td right className="num">{amount(h.tokens)}</Td>
                    <Td right>
                      <span className="inline-flex items-center gap-2.5">
                        <span className="w-20 h-1 rounded-full bg-white/[0.06] overflow-hidden hidden sm:inline-block">
                          <span className="block h-full bg-fg/70" style={{ width: `${Math.min(100, h.pct * 4)}%` }} />
                        </span>
                        <span className="num w-12 text-right">{h.pct.toFixed(2)}%</span>
                      </span>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty title="No holders yet" />
          ))}

        {tab === "buybacks" &&
          (burns.data?.length ? (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-elev">
                <tr className="border-b border-line">
                  <Th>Time</Th>
                  <Th right>Spent</Th>
                  <Th right>Burned</Th>
                  <Th right>Pot before</Th>
                  <Th right> </Th>
                </tr>
              </thead>
              <tbody>
                {burns.data.map((b) => (
                  <tr key={b.id} className="border-b border-line last:border-0 hover:bg-white/[0.015]">
                    <Td className="text-faint text-xs">{ago(b.ts)}</Td>
                    <Td right className="num">
                      {amount(b.spentUi)} {c.quote.symbol} <span className="text-faint">· {usd(b.spentUsd)}</span>
                    </Td>
                    <Td right className="num text-burn">
                      <span className="inline-flex items-center gap-1"><BurnIcon className="size-3" /> {amount(b.tokens)} {c.symbol}</span>
                    </Td>
                    <Td right className="num text-muted">{usd(b.potBeforeUsd)}</Td>
                    <Td right>{txLink(b.tx)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<BurnIcon className="size-4" />} title="No buybacks yet" body="The Equalizer starts buying back as soon as a trader sells in profit and there are fees to spend." />
          ))}

        {tab === "refunds" &&
          (payouts.data?.length ? (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-elev">
                <tr className="border-b border-line">
                  <Th>Time</Th>
                  <Th>Wallet</Th>
                  <Th right>Refunded</Th>
                  <Th right>Still queued</Th>
                  <Th right> </Th>
                </tr>
              </thead>
              <tbody>
                {payouts.data.map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-0 hover:bg-white/[0.015]">
                    <Td className="text-faint text-xs">{ago(p.ts)}</Td>
                    <Td>{who(p.wallet)}</Td>
                    <Td right className="num text-shield">
                      {amount(p.amountUi)} {c.quote.symbol} <span className="text-faint">· {usd(p.amountUsd)}</span>
                    </Td>
                    <Td right className="num">{p.full ? <Badge tone="up">Paid in full</Badge> : <span className="text-gold">{amount(p.remainingUi)} {c.quote.symbol}</span>}</Td>
                    <Td right>{txLink(p.tx)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<RefundIcon className="size-4" />} title="No refunds yet" body="When someone sells at a loss, their refund shows up here." />
          ))}

        {tab === "queue" &&
          (queue.data?.length ? (
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-elev">
                <tr className="border-b border-line">
                  <Th>#</Th>
                  <Th>Wallet</Th>
                  <Th right>Loss</Th>
                  <Th right>Refunded</Th>
                  <Th right>Owed</Th>
                  <Th right>Waiting</Th>
                </tr>
              </thead>
              <tbody>
                {queue.data.map((q) => (
                  <tr key={q.wallet} className="border-b border-line last:border-0 hover:bg-white/[0.015]">
                    <Td className="text-faint num">{q.queuePosition}</Td>
                    <Td>{who(q.wallet)}</Td>
                    <Td right className="num text-down">{amount(q.loss.ui)}</Td>
                    <Td right className="num text-shield">{amount(q.paid.ui)}</Td>
                    <Td right className="num text-gold">{amount(q.owed.ui)}</Td>
                    <Td right className="text-faint text-xs">{q.queuedAt ? ago(q.queuedAt) : "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<RefundIcon className="size-4" />} title="Nobody is waiting" body="Every realized loss on this coin has been refunded." />
          ))}
      </div>
    </div>
  );
}
