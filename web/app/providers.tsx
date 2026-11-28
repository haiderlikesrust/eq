"use client";

import type { Adapter } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { RuntimeConfig } from "@eq/shared";
import { WalletModalProvider } from "@/components/wallet/WalletModal";
import { API_URL } from "@/lib/api";
import { DemoWalletAdapter } from "@/lib/demoWallet";

const fallback: RuntimeConfig = {
  cluster: "mainnet-beta",
  demo: false,
  rpc: "https://api.mainnet-beta.solana.com",
  treasury: "",
  startMcapUsd: 2500,
  graduationMcapUsd: 30000,
  taxBps: 300,
};

const RuntimeContext = createContext<RuntimeConfig & { loaded: boolean; offline: boolean }>({ ...fallback, loaded: false, offline: false });
export const useRuntime = () => useContext(RuntimeContext);

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }));
  const [cfg, setCfg] = useState({ ...fallback, loaded: false, offline: false });

  // cluster, demo mode, RPC and the treasury come from the backend at runtime
  useEffect(() => {
    let stop = false;
    const load = () =>
      fetch(`${API_URL}/api/config`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<RuntimeConfig>) : Promise.reject()))
        .then((c) => !stop && setCfg({ ...c, loaded: true, offline: false }))
        .catch(() => {
          if (stop) return;
          setCfg((p) => ({ ...p, loaded: true, offline: true }));
          setTimeout(load, 4000);
        });
    load();
    return () => {
      stop = true;
    };
  }, []);

  // Phantom, Solflare, Backpack and other Wallet Standard wallets register themselves; the demo wallet is for the demo market
  const wallets = useMemo<Adapter[]>(() => (cfg.demo ? [new DemoWalletAdapter()] : []), [cfg.demo]);

  return (
    <RuntimeContext.Provider value={cfg}>
      <ConnectionProvider endpoint={cfg.rpc} config={{ commitment: "confirmed" }}>
        <WalletProvider wallets={wallets} autoConnect>
          <QueryClientProvider client={queryClient}>
            <WalletModalProvider>{children}</WalletModalProvider>
          </QueryClientProvider>
        </WalletProvider>
      </ConnectionProvider>
    </RuntimeContext.Provider>
  );
}
