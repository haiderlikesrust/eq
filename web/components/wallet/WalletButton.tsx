"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { ChevronDown, Copy, LogOut, PieChart, Wallet } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useBalances } from "@/lib/api";
import { amount, short } from "@/lib/format";
import { useAddress } from "@/lib/wallet";
import { useWalletModal } from "./WalletModal";

export function WalletButton() {
  const address = useAddress();
  const { disconnect, connecting } = useWallet();
  const { open } = useWalletModal();
  const { data: bal } = useBalances(address);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [menu]);

  if (!address)
    return (
      <Button variant="primary" size="md" onClick={open} disabled={connecting} className="h-9">
        <Wallet className="size-4" />
        {connecting ? "Connecting…" : "Connect"}
      </Button>
    );

  const sol = bal ? Number(bal.sol) / 1e9 : null;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 h-9 pl-2.5 pr-2 rounded-xl border border-line bg-elev-2 hover:border-line-strong transition-colors whitespace-nowrap">
        <span className="size-2 rounded-full bg-up" />
        <span className="num text-[13px] text-muted hidden sm:inline">{sol === null ? "…" : `${amount(sol)} SOL`}</span>
        <span className="font-mono text-[13px]">{short(address, 3)}</span>
        <ChevronDown className="size-3.5 text-faint" />
      </button>
      {menu && (
        <div className="absolute right-0 mt-2 w-52 surface p-1.5 shadow-2xl shadow-black/60 animate-fade-up z-50">
          <Link href="/portfolio" onClick={() => setMenu(false)} className="flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-sm text-muted hover:text-fg hover:bg-white/5">
            <PieChart className="size-4" /> Portfolio & refunds
          </Link>
          <button onClick={() => navigator.clipboard?.writeText(address).then(() => setMenu(false))} className="w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-sm text-muted hover:text-fg hover:bg-white/5">
            <Copy className="size-4" /> Copy address
          </button>
          <button onClick={() => disconnect().then(() => setMenu(false))} className="w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-sm text-muted hover:text-down hover:bg-white/5">
            <LogOut className="size-4" /> Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
