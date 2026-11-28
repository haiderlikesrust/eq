"use client";

import Link from "next/link";
import { brand, explorer } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { CopyAddress } from "./Copy";
import { LogoMark } from "./LogoMark";

export function Footer() {
  const { treasury, cluster, demo } = useRuntime();
  return (
    <footer className="border-t border-line mt-24">
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 py-10 flex flex-col md:flex-row gap-8 md:items-center justify-between">
        <div className="flex items-center gap-3">
          <LogoMark size={24} />
          <div>
            <div className="text-sm font-medium">{brand.name}</div>
            <div className="text-xs text-faint">Built on Meteora Dynamic Bonding Curve · DAMM v2</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-faint">
          <Link href="/how" className="hover:text-fg">How it works</Link>
          <Link href="/treasury" className="hover:text-fg">Treasury</Link>
          <Link href="/launch" className="hover:text-fg">Launch</Link>
          {treasury && (
            <span className="inline-flex items-center gap-2">
              Treasury
              {demo ? <CopyAddress value={treasury} /> : (
                <a href={explorer(cluster).address(treasury)} target="_blank" rel="noreferrer" className="font-mono hover:text-fg">
                  {treasury.slice(0, 4)}…{treasury.slice(-4)}
                </a>
              )}
            </span>
          )}
        </div>
      </div>
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pb-10 text-[11px] leading-relaxed text-faint/80 max-w-3xl">
        Meme coins are extremely risky. Refunds are paid only from each coin&apos;s own insurance pool, which is funded by that coin&apos;s fees; when a
        pool is short, refunds are partial and queued. Nothing here is financial advice.
      </div>
    </footer>
  );
}
