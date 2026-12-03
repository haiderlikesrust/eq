"use client";

import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowUpRight, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useRuntime } from "@/app/providers";
import { BurnIcon } from "@/components/icons";

const Ctx = createContext<{ open: () => void; close: () => void }>({ open: () => {}, close: () => {} });
export const useWalletModal = () => useContext(Ctx);

export function WalletModalProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const open = useCallback(() => setVisible(true), []);
  const close = useCallback(() => setVisible(false), []);
  return (
    <Ctx.Provider value={{ open, close }}>
      {children}
      {visible && <WalletModal onClose={close} />}
    </Ctx.Provider>
  );
}

const INSTALL = [
  { name: "Phantom", url: "https://phantom.com/download" },
  { name: "Solflare", url: "https://solflare.com/download" },
  { name: "Backpack", url: "https://backpack.app/downloads" },
];

function WalletModal({ onClose }: { onClose: () => void }) {
  const { wallets, select, connected, connect, wallet } = useWallet();
  const { demo } = useRuntime();
  const [pending, setPending] = useState<string | null>(null);
  const ready = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);

  useEffect(() => {
    if (connected) onClose();
  }, [connected, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choose = (name: string) => {
    setPending(name);
    // a newly selected wallet is connected by the provider's autoConnect (its listeners have to be attached first);
    // the wallet that's already selected but disconnected is connected directly
    if (wallet?.adapter.name === name) connect().catch(() => setPending(null));
    else select(name as WalletName);
  };

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center p-4" role="dialog" aria-modal>
      <button aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-[fade-up_0.2s_ease-out]" onClick={onClose} />
      <div className="relative w-full max-w-[380px] surface p-5 animate-fade-up shadow-2xl shadow-black/60">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-[15px] font-medium">Connect a wallet</div>
            <div className="text-xs text-faint mt-0.5">{demo ? "Demo market: the demo wallet comes pre-funded and nothing is sent on-chain." : "Solana wallets"}</div>
          </div>
          <button onClick={onClose} className="grid place-items-center size-8 rounded-lg text-faint hover:text-fg hover:bg-white/5">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-1.5">
          {ready.map((w) => {
            const burner = w.adapter.name === "Demo Wallet";
            return (
              <button
                key={w.adapter.name}
                onClick={() => choose(w.adapter.name)}
                className="w-full flex items-center gap-3 h-12 px-3 rounded-xl border border-line bg-elev-2 hover:border-line-strong hover:bg-elev-3 transition-colors text-left"
              >
                {burner ? (
                  <span className="grid place-items-center size-7 rounded-lg bg-burn-soft text-burn">
                    <BurnIcon className="size-4" />
                  </span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={w.adapter.icon} alt="" className="size-7 rounded-lg" />
                )}
                <span className="text-sm font-medium flex-1">{burner ? "Demo wallet" : w.adapter.name}</span>
                <span className="text-[11px] text-faint">{pending === w.adapter.name ? "Connecting…" : burner ? "Pre-funded" : "Detected"}</span>
              </button>
            );
          })}
          {!ready.length && (
            <div className="well p-4">
              <div className="text-sm text-muted">No Solana wallet found in this browser.</div>
              <div className="mt-3 space-y-1">
                {INSTALL.map((w) => (
                  <a key={w.name} href={w.url} target="_blank" rel="noreferrer" className="flex items-center justify-between h-9 px-2 rounded-lg text-sm text-muted hover:text-fg hover:bg-white/5">
                    Get {w.name}
                    <ArrowUpRight className="size-3.5" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
