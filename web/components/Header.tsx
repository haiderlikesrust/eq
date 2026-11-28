"use client";

import clsx from "clsx";
import { Menu, Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useRuntime } from "@/app/providers";
import { Wordmark } from "./LogoMark";
import { Notifications } from "./Notifications";
import { ButtonLink } from "./ui";
import { WalletButton } from "./wallet/WalletButton";

const NAV = [
  { href: "/", label: "Explore" },
  { href: "/portfolio", label: "Refunds" },
  { href: "/treasury", label: "Treasury" },
  { href: "/how", label: "How it works" },
];

/** Demo or devnet, shown next to the wallet so nobody mistakes it for mainnet. Nothing on mainnet. */
function Network() {
  const { demo, cluster } = useRuntime();
  if (!demo && cluster !== "devnet") return null;
  return (
    <span className="hidden xl:inline-flex h-7 items-center gap-1.5 px-2.5 rounded-full border border-line text-[11px] font-medium text-muted">
      <span className={clsx("size-1.5 rounded-full", demo ? "bg-burn" : "bg-gold")} />
      {demo ? "Demo" : "Devnet"}
    </span>
  );
}

export function Header() {
  const path = usePathname();
  const { offline } = useRuntime();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <header className="sticky top-0 z-40 glass border-b border-line">
      {offline && <div className="bg-down-soft text-down text-xs text-center py-1.5">Can&apos;t reach the backend. Start it with <code className="font-mono">pnpm demo</code>.</div>}
      <div className="mx-auto max-w-[1320px] px-4 sm:px-6 h-16 flex items-center gap-6">
        <Link href="/" aria-label="Equalize home" className="shrink-0">
          <Wordmark size={18} />
        </Link>

        <nav className="hidden lg:flex items-center gap-0.5 rounded-full border border-line bg-white/[0.02] p-1">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={clsx(
                "h-8 px-3.5 rounded-full text-[13px] font-medium inline-flex items-center transition-colors",
                active(n.href) ? "bg-white/[0.08] text-fg" : "text-muted hover:text-fg",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2 min-w-0">
          <Network />
          <div className="hidden sm:block">
            <ButtonLink href="/launch" variant="secondary" size="md" className="h-9">
              <Plus className="size-4" /> Launch
            </ButtonLink>
          </div>
          <Notifications />
          <WalletButton />
          <button aria-label="Menu" onClick={() => setOpen((o) => !o)} className="lg:hidden grid place-items-center size-9 rounded-xl border border-line text-muted">
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="lg:hidden border-t border-line px-4 py-3 space-y-1 animate-fade-up">
          {[{ href: "/launch", label: "Launch a coin" }, ...NAV].map((n) => (
            <Link key={n.href} href={n.href} className={clsx("flex h-10 items-center px-3 rounded-lg text-sm", active(n.href) ? "bg-white/[0.05] text-fg" : "text-muted")}>
              {n.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
