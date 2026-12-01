import { ArrowRight, Coins } from "lucide-react";
import Link from "next/link";
import { BurnIcon, RefundIcon } from "@/components/icons";

/** Fee → split → the two mechanisms, as three connected cards. */
export function HowStrip() {
  return (
    <section>
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">How it works</div>
          <h2 className="text-xl sm:text-2xl font-medium tracking-tight">One fee, two jobs.</h2>
        </div>
        <Link href="/how" className="text-[13px] text-faint hover:text-fg inline-flex items-center gap-1">
          The details <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="mt-5 grid lg:grid-cols-[1fr_auto_1fr_1fr] gap-3 items-stretch">
        <div className="surface p-5">
          <div className="grid place-items-center size-9 rounded-xl bg-white/[0.05] text-fg">
            <Coins className="size-4" />
          </div>
          <div className="mt-4 text-[15px] font-medium">3% on every buy and sell</div>
          <p className="mt-1.5 text-[13px] text-muted leading-relaxed">
            Charged by the coin&apos;s own pool on Montra, before and after graduation, wherever the trade comes from. Montra keeps 0.4% of the trade;
            one treasury wallet claims the other 2.6% for every coin and splits it 50/50.
          </p>
        </div>
        <div className="hidden lg:grid place-items-center px-1 text-faint">
          <ArrowRight className="size-4" />
        </div>
        <div className="surface p-5 relative overflow-hidden">
          <div className="absolute -top-16 -right-10 size-40 rounded-full bg-burn/10 blur-3xl" />
          <div className="grid place-items-center size-9 rounded-xl bg-burn-soft text-burn">
            <BurnIcon className="size-4" />
          </div>
          <div className="mt-4 text-[15px] font-medium">Equalizer</div>
          <p className="mt-1.5 text-[13px] text-muted leading-relaxed">
            Every time a trader sells in profit, that profit is added to the coin&apos;s pot. The Equalizer keeps buying the coin back and burning it
            until the pot is back to zero. No cap — it runs whenever there are fees.
          </p>
        </div>
        <div className="surface p-5 relative overflow-hidden">
          <div className="absolute -top-16 -right-10 size-40 rounded-full bg-shield/10 blur-3xl" />
          <div className="grid place-items-center size-9 rounded-xl bg-shield-soft text-shield">
            <RefundIcon className="size-4" />
          </div>
          <div className="mt-4 text-[15px] font-medium">Insurance</div>
          <p className="mt-1.5 text-[13px] text-muted leading-relaxed">
            Sell at a loss and the loss is refunded 100%, sent to your wallet. If the pool is short — say you lost 500 and it holds 300 — you get 150
            now and the remaining 350 is queued and sent as soon as it refills.
          </p>
        </div>
      </div>
    </section>
  );
}
