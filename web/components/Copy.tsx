"use client";

import clsx from "clsx";
import { Check, Copy as CopyIcon } from "lucide-react";
import { useState } from "react";
import { short } from "@/lib/format";

export function CopyAddress({ value, className, chars = 4, label }: { value: string; className?: string; chars?: number; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
      className={clsx("inline-flex items-center gap-1.5 font-mono text-xs text-muted hover:text-fg transition-colors", className)}
      title="Copy"
    >
      {label ?? short(value, chars)}
      {done ? <Check className="size-3.5 text-up" /> : <CopyIcon className="size-3.5 opacity-60" />}
    </button>
  );
}
