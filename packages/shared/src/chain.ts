/**
 * Elysium (Kinetiq's rollup, settling to HyperEVM) and Montra, the launchpad every Equalize coin launches on.
 * No viem import, so this stays browser-light.
 */

export const CHAIN_ID = 99901;
export const CHAIN_NAME = "Elysium";

/**
 * Montra's RPC. It reads from Elysium nodes, and it is the public way to send to Elysium: it posts Montra's own
 * transactions (launches, trades, claims, approvals, burns) and plain HYPE transfers into the rollup's inbox, where
 * they run about 30 seconds later, one at a time per account.
 */
export const MONTRA_RPC = "https://rpc.montramarkets.xyz";
/** Montra's public API: the pairs a launch can use, their launch rows and their USD prices. */
export const MONTRA_API = "https://api.montramarkets.xyz";
export const MONTRA_SITE = "https://montramarkets.xyz";
/** Montra's address book on Elysium: every other contract address is read from it by name. */
export const MONTRA_REGISTRY = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7";

/** Native HYPE as a pair: the zero address, as Uniswap v4 names it. */
export const NATIVE = "0x0000000000000000000000000000000000000000";
export const NATIVE_SYMBOL = "HYPE";
export const NATIVE_DECIMALS = 18;

/** What a wallet needs to add Elysium (EIP-3085). */
export const walletChain = {
  chainId: `0x${CHAIN_ID.toString(16)}`,
  chainName: CHAIN_NAME,
  nativeCurrency: { name: NATIVE_SYMBOL, symbol: NATIVE_SYMBOL, decimals: NATIVE_DECIMALS },
  rpcUrls: [MONTRA_RPC],
};

/** Montra's own pages for a coin and a wallet. */
export const links = {
  token: (a: string) => `${MONTRA_SITE}/token/${a.toLowerCase()}`,
  wallet: (a: string) => `${MONTRA_SITE}/wallet/${a.toLowerCase()}`,
};

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
export const isAddress = (s: string | undefined | null): s is string => !!s && ADDRESS.test(s);

/** A link a browser can load: ipfs:// through a gateway that serves it, http(s) as it is, anything else dropped. */
export function mediaUrl(uri: string | undefined | null): string {
  const s = (uri ?? "").trim();
  if (/^ipfs:\/\//i.test(s)) return `https://ipfs.filebase.io/ipfs/${s.replace(/^ipfs:\/\/(ipfs\/)?/i, "")}`;
  return /^https?:\/\//i.test(s) ? s : "";
}
