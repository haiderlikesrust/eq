"use client";

import clsx from "clsx";
import { useState } from "react";

export function QuoteLogo({ logo, symbol, size = 16, className }: { logo?: string; symbol: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!logo || broken)
    return (
      <span className={clsx("grid place-items-center rounded-full bg-white/10 text-[9px] font-semibold text-muted shrink-0", className)} style={{ width: size, height: size }}>
        {symbol.slice(0, 1)}
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logo} alt="" width={size} height={size} onError={() => setBroken(true)} className={clsx("rounded-full object-cover shrink-0 bg-white/5", className)} style={{ width: size, height: size }} />;
}

/** "paired with" chip: the quote's logo and symbol. */
export function QuoteChip({ logo, symbol, className, size = "sm" }: { logo?: string; symbol: string; className?: string; size?: "sm" | "md" }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-md bg-white/[0.05] text-muted font-medium", size === "sm" ? "h-[22px] pl-1 pr-1.5 text-[11px]" : "h-7 pl-1.5 pr-2.5 text-xs", className)}>
      <QuoteLogo logo={logo} symbol={symbol} size={size === "sm" ? 14 : 18} />
      {symbol}
    </span>
  );
}
