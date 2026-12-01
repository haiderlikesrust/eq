"use client";

import { ArrowRight } from "lucide-react";
import { useRuntime } from "@/app/providers";
import { BurnIcon, RefundIcon } from "@/components/icons";
import { ButtonLink } from "@/components/ui";

export function Hero() {
  const { graduationMultiple } = useRuntime();
  return (
    <section className="relative pt-16 sm:pt-24 pb-10 sm:pb-14 text-center">
      <div className="pointer-events-none absolute inset-x-0 -top-16 h-[560px] hairline-grid fade-mask-b opacity-50 -z-10" />
      <div className="pointer-events-none absolute left-1/2 top-10 -z-10 h-72 w-[min(720px,90vw)] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,122,61,0.09),transparent)] blur-2xl" />
      <div className="relative animate-fade-up">
        <h1 className="mx-auto text-[40px] leading-[1.04] sm:text-6xl lg:text-[72px] font-semibold tracking-[-0.035em]">
          Profits get <span className="text-burn">burned</span>.
          <br />
          Losses get <span className="text-shield">refunded</span>.
        </h1>
        <p className="mx-auto mt-6 text-[15px] sm:text-base text-muted leading-relaxed max-w-[560px]">
          Launch a coin paired with HYPE or a stock token. Every buy and sell pays 3%: half buys the coin back and burns it while traders are sitting
          on profits they took out, half refunds traders&apos; losses, 100% with no cap.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/launch" variant="primary" size="lg">
            Launch a coin <ArrowRight className="size-4" />
          </ButtonLink>
          <ButtonLink href="#explore" variant="secondary" size="lg">
            Explore coins
          </ButtonLink>
        </div>
        <div className="mx-auto mt-12 grid sm:grid-cols-2 gap-3 max-w-[640px] text-left">
          <div className="surface p-4 flex gap-3 items-start">
            <div className="grid place-items-center size-9 rounded-xl bg-burn-soft text-burn shrink-0">
              <BurnIcon className="size-5" />
            </div>
            <div>
              <div className="text-[13px] font-medium">Equalizer · half the fee</div>
              <div className="text-xs text-faint leading-relaxed mt-0.5">Profit taken goes in the pot. Fees buy back and burn until it&apos;s zero.</div>
            </div>
          </div>
          <div className="surface p-4 flex gap-3 items-start">
            <div className="grid place-items-center size-9 rounded-xl bg-shield-soft text-shield shrink-0">
              <RefundIcon className="size-5" />
            </div>
            <div>
              <div className="text-[13px] font-medium">Insurance · half the fee</div>
              <div className="text-xs text-faint leading-relaxed mt-0.5">Realized losses refunded in full. Short pool: half now, the rest queued.</div>
            </div>
          </div>
        </div>
        <div className="mt-6 text-xs text-faint num">
          On Elysium, through Montra: every coin&apos;s supply is locked in its pool from the first block, and it graduates at {graduationMultiple.toFixed(1)}× its
          opening price.
        </div>
      </div>
    </section>
  );
}
