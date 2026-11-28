"use client";

import { BaseSignerWalletAdapter, WalletNotConnectedError, WalletReadyState, isVersionedTransaction, type TransactionOrVersionedTransaction, type WalletName } from "@solana/wallet-adapter-base";
import { Keypair, type PublicKey, type TransactionVersion } from "@solana/web3.js";

export const DemoWalletName = "Demo Wallet" as WalletName<"Demo Wallet">;
const KEY = "eq-demo-wallet";

/**
 * A wallet for the demo market only: its keypair lives in this browser's localStorage so a demo account (and its
 * positions and refunds) survives reloads. The demo backend never sends anything on-chain, so the key holds nothing.
 */
export class DemoWalletAdapter extends BaseSignerWalletAdapter<"Demo Wallet"> {
  name = DemoWalletName;
  url = "https://equalize.fun";
  icon =
    "data:image/svg+xml;base64," +
    btoa(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#1a1a1f"/><rect x="8" y="10.5" width="16" height="3.6" rx="1.8" fill="#ff7a3d"/><rect x="8" y="17.9" width="16" height="3.6" rx="1.8" fill="#5eead4"/></svg>',
    );
  readonly supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set(["legacy", 0] as TransactionVersion[]);
  private keypair: Keypair | null = null;

  get connecting() {
    return false;
  }
  get publicKey(): PublicKey | null {
    return this.keypair?.publicKey ?? null;
  }
  get readyState() {
    return typeof window === "undefined" ? WalletReadyState.Unsupported : WalletReadyState.Loadable;
  }

  async connect() {
    let kp: Keypair | null = null;
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved) as number[]));
    } catch {
      kp = null;
    }
    if (!kp) {
      kp = Keypair.generate();
      try {
        localStorage.setItem(KEY, JSON.stringify(Array.from(kp.secretKey)));
      } catch {
        // storage blocked: the demo account lasts for this session
      }
    }
    this.keypair = kp;
    this.emit("connect", kp.publicKey);
  }

  async disconnect() {
    this.keypair = null;
    this.emit("disconnect");
  }

  async signTransaction<T extends TransactionOrVersionedTransaction<this["supportedTransactionVersions"]>>(tx: T): Promise<T> {
    if (!this.keypair) throw new WalletNotConnectedError();
    if (isVersionedTransaction(tx)) tx.sign([this.keypair]);
    else tx.partialSign(this.keypair);
    return tx;
  }
}
