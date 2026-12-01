"use client";

import clsx from "clsx";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import type { TxState } from "@/lib/tx";

export function TxStatus({ state, className }: { state: TxState; className?: string }) {
  if (state.status === "idle") return null;
  const tone = { pending: "text-muted", success: "text-up", error: "text-down", idle: "" }[state.status];
  const Icon = state.status === "pending" ? Loader2 : state.status === "success" ? CheckCircle2 : AlertCircle;
  return (
    <div className={clsx("flex items-start gap-2 text-xs leading-relaxed", tone, className)}>
      <Icon className={clsx("size-3.5 mt-0.5 shrink-0", state.status === "pending" && "animate-spin")} />
      <span className="flex-1">{state.message}</span>
    </div>
  );
}
