/** Number formatting for a market UI: compact, tabular, and readable for the tiny prices meme coins have. */

const SUB = "₀₁₂₃₄₅₆₇₈₉";
const subscript = (n: number) => String(n).split("").map((d) => SUB[Number(d)]).join("");

/** Small numbers with a zero count: 0.00002906 -> 0.0₄2906. */
export function tiny(n: number, sig = 4): string {
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: abs >= 1000 ? 0 : 2 });
  if (abs >= 0.001) return n.toFixed(Math.min(6, sig + 2)).replace(/0+$/, "").replace(/\.$/, "");
  const s = abs.toFixed(20);
  const frac = s.split(".")[1] ?? "";
  const zeros = frac.match(/^0*/)?.[0].length ?? 0;
  const digits = frac.slice(zeros, zeros + sig).replace(/0+$/, "");
  return `${n < 0 ? "-" : ""}0.0${subscript(zeros)}${digits || "0"}`;
}

export function usd(n: number | null | undefined, opts: { compact?: boolean; cents?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (opts.compact !== false && abs >= 10_000) return `${sign}$${compact(abs)}`;
  if (abs >= 100) return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: opts.cents ? 2 : 0 })}`;
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`;
  if (abs >= 0.01) return `${sign}$${abs.toFixed(opts.cents === false ? 2 : 3)}`;
  if (abs === 0) return "$0";
  return `${sign}$${tiny(abs)}`;
}

export function compact(n: number): string {
  const abs = Math.abs(n);
  // 30.0K -> 30K, 2.50K -> 2.5K
  const trim = (x: string) => (x.includes(".") ? x.replace(/0+$/, "").replace(/\.$/, "") : x);
  const f = (v: number, s: string) => `${trim(v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2))}${s}`;
  if (abs >= 1e9) return f(n / 1e9, "B");
  if (abs >= 1e6) return f(n / 1e6, "M");
  if (abs >= 1e3) return f(n / 1e3, "K");
  return n.toLocaleString("en-US", { maximumFractionDigits: abs >= 10 ? 0 : 2 });
}

/** A token amount in whole units. */
export function amount(n: number, max = 4): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e6) return compact(n);
  if (abs >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (abs >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (abs === 0) return "0";
  if (abs >= 0.0001) return n.toLocaleString("en-US", { maximumFractionDigits: max });
  return tiny(n);
}

export const pct = (n: number, digits = 1) => `${n > 0 ? "+" : ""}${(n * 100).toFixed(digits)}%`;
export const pctPlain = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`;

export const short = (a: string, n = 4) => (a.length > n * 2 + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a);

export function ago(ts: number, now = Date.now() / 1000): string {
  const d = Math.max(0, Math.floor(now - ts));
  if (d < 5) return "now";
  if (d < 60) return `${d}s`;
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86_400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86_400)}d`;
}

/** Parses a user-typed amount into raw units without float rounding. */
export function toRaw(input: string, decimals: number): bigint {
  const s = input.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") return 0n;
  const [w = "0", f = ""] = s.split(".");
  return BigInt(w || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export function fromRaw(raw: string | bigint, decimals: number): number {
  const b = typeof raw === "bigint" ? raw : BigInt(raw || "0");
  return Number(b) / 10 ** decimals;
}

/** Raw -> an input string, trimmed. */
export function rawToInput(raw: bigint, decimals: number, maxFrac = 6): string {
  const whole = raw / 10n ** BigInt(decimals);
  const frac = (raw % 10n ** BigInt(decimals)).toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}
