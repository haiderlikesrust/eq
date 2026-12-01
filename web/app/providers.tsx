"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { CHAIN_ID, MONTRA_RPC, TAX_BPS, graduationMultiple, type RuntimeConfig } from "@eq/shared";
import { WalletModalProvider } from "@/components/wallet/WalletModal";
import { API_URL } from "@/lib/api";
import { WalletProvider } from "@/lib/wallet";

const fallback: RuntimeConfig = {
  demo: false,
  chainId: CHAIN_ID,
  rpc: MONTRA_RPC,
  treasury: "",
  taxBps: TAX_BPS,
  graduationMultiple: graduationMultiple(),
};

const RuntimeContext = createContext<RuntimeConfig & { loaded: boolean; offline: boolean }>({ ...fallback, loaded: false, offline: false });
export const useRuntime = () => useContext(RuntimeContext);

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }));
  const [cfg, setCfg] = useState({ ...fallback, loaded: false, offline: false });

  // demo mode and the treasury come from the backend at runtime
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

  return (
    <RuntimeContext.Provider value={cfg}>
      <WalletProvider demo={cfg.demo} ready={cfg.loaded && !cfg.offline}>
        <QueryClientProvider client={queryClient}>
          <WalletModalProvider>{children}</WalletModalProvider>
        </QueryClientProvider>
      </WalletProvider>
    </RuntimeContext.Provider>
  );
}
