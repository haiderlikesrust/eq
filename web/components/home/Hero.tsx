"use client";

import { ArrowRight, Flame, ShieldCheck } from "lucide-react";
import dynamic from "next/dynamic";
import { useRuntime } from "@/app/providers";
import { ButtonLink, LiveDot } from "@/components/ui";
import { compact } from "@/lib/format";

const CoinScene = dynamic(() => import("@/components/three/Coin3D").then((m) => m.CoinScene), {
  ssr: false,
  loading: () => <div className="size-full grid place-items-center"><div className="size-48 rounded-full skeleton" /></div>,
});

export function Hero() {
  const { startMcapUsd, graduationMcapUsd } = useRuntime();
  return (
    <section className="relative grid lg:grid-cols-[1.05fr_1fr] gap-6 lg:gap-2 items-center pt-10 sm:pt-16 lg:pt-12 pb-6">
      <div className="pointer-events-none absolute inset-x-0 -top-16 h-[620px] hairline-grid fade-mask-b opacity-60 -z-10" />
      <div className="relative z-10 animate-fade-up">
        <div className="inline-flex items-center gap-2 h-7 pl-2.5 pr-3 rounded-full border border-line bg-elev text-xs text-muted">
          <LiveDot /> Live on Meteora · 3% on every trade
        </div>
        <h1 className="mt-6 text-[40px] leading-[1.04] sm:text-6xl lg:text-[68px] font-semibold tracking-[-0.035em]">
          Profits get <span className="text-burn">burned</span>.
          <br />
          Losses get <span className="text-shield">refunded</span>.
        </h1>
        <p className="mt-6 text-[15px] sm:text-base text-muted leading-relaxed max-w-[520px]">
          Launch a coin on any pair. Every buy and sell pays 3%: half buys the coin back and burns it while traders are sitting on profits they took
          out, half refunds traders&apos; losses — 100%, no cap.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href="/launch" variant="primary" size="lg">
            Launch a coin <ArrowRight className="size-4" />
          </ButtonLink>
          <ButtonLink href="#explore" variant="secondary" size="lg">
            Explore coins
          </ButtonLink>
        </div>
        <div className="mt-10 grid sm:grid-cols-2 gap-3 max-w-[560px]">
          <div className="flex gap-3 items-start">
            <div className="grid place-items-center size-8 rounded-lg bg-burn-soft text-burn shrink-0">
              <Flame className="size-4" />
            </div>
            <div>
              <div className="text-[13px] font-medium">Equalizer · half the fee</div>
              <div className="text-xs text-faint leading-relaxed mt-0.5">Profit taken goes in the pot. Fees buy back + burn until it&apos;s zero.</div>
            </div>
          </div>
          <div className="flex gap-3 items-start">
            <div className="grid place-items-center size-8 rounded-lg bg-shield-soft text-shield shrink-0">
              <ShieldCheck className="size-4" />
            </div>
            <div>
              <div className="text-[13px] font-medium">Insurance · half the fee</div>
              <div className="text-xs text-faint leading-relaxed mt-0.5">Realized losses refunded in full. Short pool: half now, rest queued.</div>
            </div>
          </div>
        </div>
        <div className="mt-8 text-xs text-faint num">
          Every coin starts at ${compact(startMcapUsd)} and graduates to Meteora DAMM v2 at ${compact(graduationMcapUsd)} market cap.
        </div>
      </div>
      <div className="relative aspect-square w-full max-w-[600px] mx-auto lg:ml-auto -mt-4 lg:mt-0">
        <div className="absolute inset-[12%] rounded-full bg-[radial-gradient(closest-side,rgba(255,122,61,0.16),transparent)] -translate-x-[12%] blur-2xl" />
        <div className="absolute inset-[12%] rounded-full bg-[radial-gradient(closest-side,rgba(94,234,212,0.12),transparent)] translate-x-[12%] blur-2xl" />
        <CoinScene className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      </div>
    </section>
  );
}
