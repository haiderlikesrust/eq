"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * Wallets, without a wallet library: browser wallets announce themselves (EIP-6963) and speak one small interface
 * (EIP-1193). The demo market has its own wallet instead: an address kept in this browser, which signs nothing
 * because the demo backend applies every action itself.
 */

export type Provider = {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, listener: (...args: never[]) => void): void;
  removeListener?(event: string, listener: (...args: never[]) => void): void;
};

export type WalletOption = { id: string; name: string; icon: string; provider: Provider | null };

type WalletState = {
  address?: string;
  /** The connected wallet's provider; null for the demo wallet. */
  provider: Provider | null;
  wallets: WalletOption[];
  connecting: string | null;
  connect(id: string): Promise<void>;
  disconnect(): void;
};

const Ctx = createContext<WalletState>({ provider: null, wallets: [], connecting: null, connect: async () => {}, disconnect: () => {} });
export const useWallet = () => useContext(Ctx);
/** The connected wallet's address (lowercase), or undefined. */
export const useAddress = () => useContext(Ctx).address;

export const DEMO_WALLET = "demo";
const SAVED = "eq-wallet";
const DEMO_ADDRESS = "eq-demo-address";

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // storage blocked: the choice lasts for this visit
  }
};

/** The demo account lives in this browser, so its positions and refunds survive a reload. */
function demoAddress() {
  let a = read(DEMO_ADDRESS);
  if (!a || !/^0x[0-9a-f]{40}$/.test(a)) {
    a = `0x${Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
    write(DEMO_ADDRESS, a);
  }
  return a;
}

export function WalletProvider({ demo, ready, children }: { demo: boolean; ready: boolean; children: ReactNode }) {
  const [found, setFound] = useState<WalletOption[]>([]);
  const [active, setActive] = useState<{ id: string; address: string; provider: Provider | null } | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const restored = useRef(false);

  // wallets announce themselves when asked; a wallet that only sets window.ethereum is listed as the browser's own
  useEffect(() => {
    if (demo) return;
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<{ info: { uuid: string; name: string; icon: string; rdns: string }; provider: Provider }>).detail;
      if (!d?.info || !d.provider) return;
      setFound((list) => (list.some((w) => w.id === d.info.rdns) ? list : [...list.filter((w) => w.id !== "injected"), { id: d.info.rdns, name: d.info.name, icon: d.info.icon, provider: d.provider }]));
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const legacy = setTimeout(() => {
      const injected = (window as { ethereum?: Provider }).ethereum;
      if (injected) setFound((list) => (list.length ? list : [{ id: "injected", name: "Browser wallet", icon: "", provider: injected }]));
    }, 400);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      clearTimeout(legacy);
    };
  }, [demo]);

  const wallets = useMemo<WalletOption[]>(() => (demo ? [{ id: DEMO_WALLET, name: "Demo wallet", icon: "", provider: null }] : found), [demo, found]);

  const disconnect = useCallback(() => {
    setActive(null);
    write(SAVED, null);
  }, []);

  const connect = useCallback(
    async (id: string) => {
      const w = wallets.find((x) => x.id === id);
      if (!w) return;
      setConnecting(id);
      try {
        if (!w.provider) setActive({ id, address: demoAddress(), provider: null });
        else {
          const accounts = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
          if (!accounts[0]) throw new Error("The wallet returned no account.");
          setActive({ id, address: accounts[0].toLowerCase(), provider: w.provider });
        }
        write(SAVED, id);
      } finally {
        setConnecting(null);
      }
    },
    [wallets],
  );

  // come back connected: eth_accounts answers without a prompt when this site was already approved
  useEffect(() => {
    if (!ready || restored.current || active) return;
    const saved = read(SAVED);
    if (!saved) return;
    const w = wallets.find((x) => x.id === saved);
    if (!w) return;
    restored.current = true;
    if (!w.provider) setActive({ id: w.id, address: demoAddress(), provider: null });
    else
      w.provider
        .request({ method: "eth_accounts" })
        .then((accounts) => {
          const a = (accounts as string[])[0];
          if (a) setActive({ id: w.id, address: a.toLowerCase(), provider: w.provider });
        })
        .catch(() => undefined);
  }, [ready, wallets, active]);

  // a saved demo wallet doesn't carry over to the real site, nor the other way round
  useEffect(() => {
    if (ready && active && (active.id === DEMO_WALLET) !== demo) setActive(null);
  }, [ready, demo, active]);

  // follow the wallet when its account changes
  useEffect(() => {
    const p = active?.provider;
    if (!p?.on) return;
    const onAccounts = ((accounts: string[]) => {
      if (accounts[0]) setActive((a) => (a ? { ...a, address: accounts[0]!.toLowerCase() } : a));
      else disconnect();
    }) as (...args: never[]) => void;
    p.on("accountsChanged", onAccounts);
    return () => p.removeListener?.("accountsChanged", onAccounts);
  }, [active?.provider, disconnect]);

  const value = useMemo<WalletState>(() => ({ address: active?.address, provider: active?.provider ?? null, wallets, connecting, connect, disconnect }), [active, wallets, connecting, connect, disconnect]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
