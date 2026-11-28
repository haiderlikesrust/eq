"use client";

import clsx from "clsx";
import { AlertCircle, ArrowUpRight, CheckCircle2, Loader2 } from "lucide-react";
import { explorer } from "@eq/shared";
import { useRuntime } from "@/app/providers";
import type { TxState } from "@/lib/tx";

export function TxStatus({ state, className }: { state: TxState; className?: string }) {
  const { cluster, demo } = useRuntime();
  if (state.status === "idle") return null;
  const tone = { pending: "text-muted", success: "text-up", error: "text-down", idle: "" }[state.status];
  const Icon = state.status === "pending" ? Loader2 : state.status === "success" ? CheckCircle2 : AlertCircle;
  const link = !demo && state.signature && state.signature !== "demo" ? explorer(cluster).tx(state.signature) : null;
  return (
    <div className={clsx("flex items-start gap-2 text-xs leading-relaxed", tone, className)}>
      <Icon className={clsx("size-3.5 mt-0.5 shrink-0", state.status === "pending" && "animate-spin")} />
      <span className="flex-1">{state.message}</span>
      {link && (
        <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-faint hover:text-fg">
          Solscan <ArrowUpRight className="size-3" />
        </a>
      )}
    </div>
  );
}
