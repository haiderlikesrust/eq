"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { walletChain, type TxEnvelope } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import { client } from "./api";
import { useWallet, type Provider } from "./wallet";

export type TxState = { status: "idle" | "pending" | "success" | "error"; message?: string; hash?: string };

export function errorMessage(e: unknown): string {
  if (!e) return "";
  const err = e as { message?: string; code?: number; shortMessage?: string };
  const msg = err.shortMessage ?? err.message ?? String(e);
  if (err.code === 4001 || /reject|denied|declined|cancel/i.test(msg)) return "Rejected in your wallet.";
  if (err.code === 4100 || /unauthori[sz]ed|not been authorized/i.test(msg)) return "Your wallet disconnected from the site or switched accounts. Reconnect and try again.";
  if (/insufficient (funds|balance)|exceeds (the )?balance/i.test(msg)) return "Not enough HYPE on Elysium to cover this and its gas.";
  if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach the server. Is the backend running?";
  return msg.split("\n")[0]!.slice(0, 180);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Puts the wallet on Elysium, adding the network (with Montra's RPC, the one that can send there) if it doesn't know it. */
async function switchToElysium(provider: Provider) {
  if (((await provider.request({ method: "eth_chainId" })) as string).toLowerCase() === walletChain.chainId) return;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: walletChain.chainId }] });
  } catch (e) {
    const err = e as { code?: number; message?: string };
    if (err.code === 4001) throw e;
    await provider.request({ method: "wallet_addEthereumChain", params: [walletChain] });
  }
  if (((await provider.request({ method: "eth_chainId" })) as string).toLowerCase() !== walletChain.chainId) throw new Error("Switch your wallet to Elysium and try again.");
}

/** Follows a transaction on Elysium until it runs. Sends go through the rollup's inbox, so this usually takes about 30 seconds. */
async function landed(rpc: string, hash: string) {
  const until = Date.now() + 10 * 60_000;
  while (Date.now() < until) {
    await sleep(2_500);
    const receipt = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionReceipt", params: [hash] }) })
      .then((r) => r.json() as Promise<{ result?: { status?: string } | null }>)
      .then((r) => r.result ?? null)
      .catch(() => null); // a missed poll is just asked again
    if (!receipt) continue;
    if (receipt.status !== "0x1") throw new Error("The transaction ran on Elysium but failed. Nothing was traded.");
    return;
  }
  throw new Error("It hasn't reached Elysium after ten minutes. Check your wallet's activity before trying again.");
}

/**
 * Backend builds → the wallet sends each call in order → wait for it to run on Elysium → tell the backend to index it
 * → refresh queries. In demo mode the backend applies the action itself and returns `demo: true`: nothing to sign.
 */
export function useTx() {
  const { address, provider } = useWallet();
  const { rpc } = useRuntime();
  const qc = useQueryClient();
  const [state, setState] = useState<TxState>({ status: "idle" });

  const run = useCallback(
    async <T extends TxEnvelope>(label: string, build: () => Promise<T>): Promise<{ res: T; hash: string } | null> => {
      if (!address) {
        setState({ status: "error", message: "Connect a wallet first." });
        return null;
      }
      setState({ status: "pending", message: "Preparing…" });
      try {
        const res = await build();
        if (res.demo || !res.calls.length) {
          const hash = res.hash ?? "demo";
          setState({ status: "success", message: `${label}: done`, hash });
          await qc.invalidateQueries();
          return { res, hash };
        }
        if (!provider) throw new Error("Connect a wallet first.");
        await switchToElysium(provider);
        let hash = "";
        for (const [i, call] of res.calls.entries()) {
          const step = res.calls.length > 1 ? ` (${i + 1} of ${res.calls.length})` : "";
          setState({ status: "pending", message: `${call.label}${step}: confirm in your wallet…` });
          hash = (await provider.request({
            method: "eth_sendTransaction",
            params: [{ from: address, to: call.to, data: call.data, value: `0x${BigInt(call.value).toString(16)}` }],
          })) as string;
          // each one has to run before the next is sent: Elysium takes them one at a time
          setState({ status: "pending", message: `${call.label}${step}: on its way to Elysium, usually about 30 seconds…`, hash });
          await landed(rpc, hash);
        }
        await client.ingest(hash).catch(() => undefined);
        setState({ status: "success", message: `${label}: confirmed`, hash });
        await qc.invalidateQueries();
        return { res, hash };
      } catch (e) {
        setState({ status: "error", message: errorMessage(e) });
        return null;
      }
    },
    [address, provider, rpc, qc],
  );

  const reset = useCallback(() => setState({ status: "idle" }), []);
  return { run, state, reset, busy: state.status === "pending" };
}
