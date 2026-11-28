"use client";

import clsx from "clsx";
import { useState } from "react";

/** Deterministic hue pair from an address, for coins without an image. */
export function hues(seed: string): [number, number] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const a = Math.abs(h) % 360;
  return [a, (a + 40 + (Math.abs(h >> 8) % 80)) % 360];
}

export function CoinAvatar({ mint, symbol, image, size = 40, className, rounded = "full" }: { mint: string; symbol: string; image?: string; size?: number; className?: string; rounded?: "full" | "xl" }) {
  const [broken, setBroken] = useState(false);
  const [a, b] = hues(mint);
  const r = rounded === "full" ? "rounded-full" : "rounded-[28%]";
  if (image && !broken)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={image} alt={symbol} width={size} height={size} onError={() => setBroken(true)} className={clsx("object-cover shrink-0 bg-elev-2 ring-1 ring-white/10", r, className)} style={{ width: size, height: size }} />
    );
  return (
    <div
      className={clsx("relative shrink-0 grid place-items-center overflow-hidden ring-1 ring-white/10", r, className)}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(120% 120% at 30% 20%, hsl(${a} 85% 62%), hsl(${b} 70% 32%) 70%, hsl(${b} 60% 14%))`,
      }}
    >
      <span className="absolute inset-0 bg-[radial-gradient(60%_40%_at_35%_25%,rgba(255,255,255,0.35),transparent)]" />
      <span className="relative font-semibold text-white/90 tracking-tight" style={{ fontSize: Math.max(10, size * 0.34) }}>
        {symbol.replace(/^\$/, "").slice(0, 2)}
      </span>
    </div>
  );
}
