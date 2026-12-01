"use client";

import { GraduationCap } from "lucide-react";
import { equalizerPolicy, insurancePolicy, type CoinDetail } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { Badge, CardHeader, IconTile, Progress } from "@/components/ui";
import { useBurns, useClaims } from "@/lib/api";
import { ago, amount, pctPlain, usd } from "@/lib/format";
import { useAddress } from "@/lib/wallet";
import { BurnIcon, RefundIcon } from "@/components/icons";

/** How far the coin is from its opening price to graduation. On Montra that is a line in the pool, not a migration. */
export function BondingCard({ c }: { c: CoinDetail }) {
  const { graduationMultiple } = useRuntime();
  const times = `${graduationMultiple.toFixed(1)}×`;
  if (c.graduated)
    return (
      <div className="surface p-4 sm:p-5">
        <CardHeader icon={<IconTile><GraduationCap className="size-4 text-gold" /></IconTile>} title="Graduated" sub={`Passed ${times} its opening price · still 3% per trade`} />
        <p className="mt-3 text-xs text-faint leading-relaxed">
          Nothing moved when it graduated: the coin trades in the same Montra pool it launched in, with its supply locked there for good. Fees keep
          feeding the Equalizer and Insurance.
        </p>
      </div>
    );
  const left = Math.max(0, c.thresholdUi - c.quoteReserveUi);
  return (
    <div className="surface p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-muted">Graduation</span>
        <span className="num text-[13px] font-medium">{pctPlain(c.progress)}</span>
      </div>
      <Progress value={c.progress} tone="fg" className="mt-2.5" height={6} />
      <div className="mt-2.5 flex justify-between text-xs text-faint num">
        <span>
          {amount(c.quoteReserveUi)} / {amount(c.thresholdUi)} {c.quote.symbol}
        </span>
        <span>{amount(left)} {c.quote.symbol} to graduate</span>
      </div>
      <p className="mt-3 text-xs text-faint leading-relaxed">
        Graduates at {times} its opening price, about {usd(c.graduationMcapUsd)} of market cap. Nothing migrates: the supply stays locked in this
        pool and the 3% fee stays.
      </p>
    </div>
  );
}

export function EqualizerCard({ c }: { c: CoinDetail }) {
  const e = c.equalizer;
  const { data: burns } = useBurns(c.mint);
  const equalized = e.profitTaken.usd > 0 ? Math.min(1, e.spent.usd / e.profitTaken.usd) : 1;
  const status =
    e.pot.usd <= 0.01
      ? { text: "Pot clear: nothing left to equalize", tone: "up" as const }
      : e.reserve.usd >= equalizerPolicy.minChunkUsd
        ? { text: `Buying back every ${equalizerPolicy.tickSeconds}s`, tone: "burn" as const }
        : { text: "Waiting for fees to buy back", tone: "neutral" as const };
  return (
    <div className="surface p-4 sm:p-5 relative overflow-hidden">
      <div className="absolute -top-20 -right-16 size-48 rounded-full bg-burn/[0.07] blur-3xl pointer-events-none" />
      <CardHeader
        icon={<IconTile tone="burn"><BurnIcon className="size-4" /></IconTile>}
        title="Equalizer"
        sub="Burns back the profit traders take out"
        aside={<Badge tone={status.tone}>{status.text}</Badge>}
      />
      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Pot left</div>
          <div className="num text-[28px] font-medium tracking-tight text-burn leading-tight mt-1">{usd(e.pot.usd)}</div>
          <div className="text-xs text-faint num">{amount(e.pot.ui)} {c.quote.symbol}</div>
        </div>
        <div className="text-right">
          <div className="eyebrow">Burned</div>
          <div className="num text-lg font-medium mt-1">{e.burnedPct.toFixed(2)}%</div>
          <div className="text-xs text-faint num">{amount(e.burnedTokens)} {c.symbol}</div>
        </div>
      </div>
      <div className="mt-4">
        <div className="flex justify-between text-[11px] text-faint mb-1.5">
          <span>Equalized</span>
          <span className="num">{usd(e.spent.usd)} of {usd(e.profitTaken.usd)}</span>
        </div>
        <Progress value={equalized} tone="burn" height={5} />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <div className="well px-3 py-2">
          <div className="text-faint text-[11px]">Profit taken</div>
          <div className="num mt-0.5">{usd(e.profitTaken.usd)}</div>
        </div>
        <div className="well px-3 py-2">
          <div className="text-faint text-[11px]">Reserve</div>
          <div className="num mt-0.5">{usd(e.reserve.usd)}</div>
        </div>
        <div className="well px-3 py-2">
          <div className="text-faint text-[11px]">Buybacks</div>
          <div className="num mt-0.5">{e.buybacks.toLocaleString()}</div>
        </div>
      </div>
      {!!burns?.length && (
        <div className="mt-4 space-y-1.5">
          {burns.slice(0, 3).map((b) => (
            <div key={b.id} className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 text-muted">
                <BurnIcon className="size-3 text-burn" /> Bought back <span className="num text-fg">{usd(b.spentUsd)}</span>, burned <span className="num text-fg">{amount(b.tokens)}</span>
              </span>
              <span className="text-faint">{ago(b.ts)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function InsuranceCard({ c }: { c: CoinDetail }) {
  const i = c.insurance;
  const address = useAddress();
  const { data: claims } = useClaims(address);
  const mine = claims?.find((x) => x.coin === c.mint);
  const coverage = i.owed.usd + i.pool.usd > 0 ? Math.min(1, i.pool.usd / Math.max(i.owed.usd, 0.0001)) : 1;
  return (
    <div className="surface p-4 sm:p-5 relative overflow-hidden">
      <div className="absolute -top-20 -right-16 size-48 rounded-full bg-shield/[0.07] blur-3xl pointer-events-none" />
      <CardHeader
        icon={<IconTile tone="shield"><RefundIcon className="size-4" /></IconTile>}
        title="Insurance"
        sub="Refunds realized losses, 100%"
        aside={i.claimants > 0 ? <Badge tone="gold">{i.claimants} in queue</Badge> : <Badge tone="up">Everyone paid</Badge>}
      />
      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Pool</div>
          <div className="num text-[28px] font-medium tracking-tight text-shield leading-tight mt-1">{usd(i.pool.usd)}</div>
          <div className="text-xs text-faint num">{amount(i.pool.ui)} {c.quote.symbol}</div>
        </div>
        <div className="text-right">
          <div className="eyebrow">Refunded</div>
          <div className="num text-lg font-medium mt-1">{usd(i.paid.usd)}</div>
          <div className="text-xs text-faint num">{i.payouts.toLocaleString()} payouts</div>
        </div>
      </div>
      <div className="mt-4">
        <div className="flex justify-between text-[11px] text-faint mb-1.5">
          <span>Queued losses covered by the pool</span>
          <span className="num">{i.owed.usd > 0 ? `${usd(i.pool.usd)} / ${usd(i.owed.usd)}` : "nothing owed"}</span>
        </div>
        <Progress value={coverage} tone="shield" height={5} />
      </div>
      <p className="mt-4 text-xs text-faint leading-relaxed">
        Losses are paid oldest first. When the pool can&apos;t cover one in full it pays {insurancePolicy.partialShareBps / 100}% of what it holds now and
        queues the rest, sent automatically as fees refill it.
      </p>
      {mine && (
        <div className="mt-4 well p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">Your claim</span>
            {mine.owed.ui > 0 ? <Badge tone="gold">#{mine.queuePosition} in queue</Badge> : <Badge tone="up">Paid in full</Badge>}
          </div>
          <Progress value={mine.loss.ui > 0 ? mine.paid.ui / mine.loss.ui : 1} tone="shield" className="mt-2.5" height={5} />
          <div className="mt-2 flex justify-between text-xs num">
            <span className="text-faint">
              Refunded {amount(mine.paid.ui)} of {amount(mine.loss.ui)} {c.quote.symbol}
            </span>
            {mine.owed.ui > 0 && <span className="text-gold">{amount(mine.owed.ui)} queued</span>}
          </div>
        </div>
      )}
    </div>
  );
}
