"use client";

import Link from "next/link";
import { links } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { CopyAddress } from "./Copy";
import { Wordmark } from "./LogoMark";

export function Footer() {
  const { treasury, demo } = useRuntime();
  return (
    <footer className="border-t border-line mt-24">
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 py-10 flex flex-col md:flex-row gap-8 md:items-center justify-between">
        <div>
          <Wordmark size={15} />
          <div className="text-xs text-faint mt-2">Built on Montra · Elysium</div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-faint">
          <Link href="/how" className="hover:text-fg">How it works</Link>
          <Link href="/treasury" className="hover:text-fg">Treasury</Link>
          <Link href="/launch" className="hover:text-fg">Launch</Link>
          {treasury && (
            <span className="inline-flex items-center gap-2">
              Treasury
              {demo ? <CopyAddress value={treasury} /> : (
                <a href={links.wallet(treasury)} target="_blank" rel="noreferrer" className="font-mono hover:text-fg">
                  {treasury.slice(0, 6)}…{treasury.slice(-4)}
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
