"use client";

import { ArrowUpRight, Wallet, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useRuntime } from "@/app/providers";
import { BurnIcon } from "@/components/icons";
import { errorMessage } from "@/lib/tx";
import { DEMO_WALLET, useWallet } from "@/lib/wallet";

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
  { name: "MetaMask", url: "https://metamask.io/download" },
  { name: "Rabby", url: "https://rabby.io" },
];

function WalletModal({ onClose }: { onClose: () => void }) {
  const { wallets, connect, connecting, address } = useWallet();
  const { demo } = useRuntime();
  const [error, setError] = useState("");

  useEffect(() => {
    if (address) onClose();
  }, [address, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choose = (id: string) => {
    setError("");
    connect(id).catch((e) => setError(errorMessage(e)));
  };

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center p-4" role="dialog" aria-modal>
      <button aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-[fade-up_0.2s_ease-out]" onClick={onClose} />
      <div className="relative w-full max-w-[380px] surface p-5 animate-fade-up shadow-2xl shadow-black/60">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-[15px] font-medium">Connect a wallet</div>
            <div className="text-xs text-faint mt-0.5">{demo ? "Demo market: the demo wallet comes pre-funded and nothing is sent on-chain." : "Any EVM wallet. Equalize runs on Elysium, and gas is paid in HYPE."}</div>
          </div>
          <button onClick={onClose} className="grid place-items-center size-8 rounded-lg text-faint hover:text-fg hover:bg-white/5">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-1.5">
          {wallets.map((w) => {
            const demoWallet = w.id === DEMO_WALLET;
            return (
              <button
                key={w.id}
                onClick={() => choose(w.id)}
                className="w-full flex items-center gap-3 h-12 px-3 rounded-xl border border-line bg-elev-2 hover:border-line-strong hover:bg-elev-3 transition-colors text-left"
              >
                {demoWallet ? (
                  <span className="grid place-items-center size-7 rounded-lg bg-burn-soft text-burn">
                    <BurnIcon className="size-4" />
                  </span>
                ) : w.icon ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={w.icon} alt="" className="size-7 rounded-lg" />
                ) : (
                  <span className="grid place-items-center size-7 rounded-lg bg-white/[0.06] text-muted">
                    <Wallet className="size-4" />
                  </span>
                )}
                <span className="text-sm font-medium flex-1">{w.name}</span>
                <span className="text-[11px] text-faint">{connecting === w.id ? "Connecting…" : demoWallet ? "Pre-funded" : "Detected"}</span>
              </button>
            );
          })}
          {!wallets.length && (
            <div className="well p-4">
              <div className="text-sm text-muted">No wallet found in this browser.</div>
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
        {error && <div className="mt-3 text-xs text-down">{error}</div>}
        {!demo && !!wallets.length && (
          <p className="mt-4 text-[11px] leading-relaxed text-faint">
            The first time you trade, your wallet is asked to add the Elysium network. Bring HYPE over from HyperEVM with{" "}
            <a href="https://montramarkets.xyz/docs/elysium" target="_blank" rel="noreferrer" className="text-muted hover:text-fg underline underline-offset-2">
              Montra&apos;s bridge
            </a>
            .
          </p>
        )}
      </div>
    </div>
  );
}
