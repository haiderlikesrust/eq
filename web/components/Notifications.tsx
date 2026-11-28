"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2, Clock3, Rocket } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { client, useNotifications } from "@/lib/api";
import { ago } from "@/lib/format";
import { useAddress } from "@/lib/wallet";
import { Empty } from "./ui";
import { BurnIcon, RefundIcon } from "@/components/icons";

const icon = {
  refund_full: <CheckCircle2 className="size-4 text-shield" />,
  refund_partial: <Clock3 className="size-4 text-gold" />,
  claim_queued: <RefundIcon className="size-4 text-shield" />,
  burn: <BurnIcon className="size-4 text-burn" />,
  launch: <Rocket className="size-4 text-muted" />,
};

/** The bell: refunds sent (in full or in part) and losses queued for this wallet. */
export function Notifications() {
  const address = useAddress();
  const { data } = useNotifications(address);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = data?.filter((n) => !n.read).length ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  if (!address) return null;
  return (
    <div className="relative" ref={ref}>
      <button
        aria-label="Notifications"
        onClick={() => {
          setOpen((o) => !o);
          if (!open && unread) client.readNotifications(address).then(() => setTimeout(() => qc.invalidateQueries({ queryKey: ["notifications", address] }), 2500));
        }}
        className="relative grid place-items-center size-9 rounded-xl border border-line bg-elev-2 hover:border-line-strong text-muted hover:text-fg transition-colors"
      >
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-shield text-[10px] font-semibold text-bg grid place-items-center num">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[340px] max-w-[calc(100vw-32px)] surface shadow-2xl shadow-black/60 animate-fade-up z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 h-11 border-b border-line">
            <span className="text-sm font-medium">Refunds & claims</span>
            <Link href="/portfolio" onClick={() => setOpen(false)} className="text-xs text-faint hover:text-fg">
              View all
            </Link>
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {!data?.length ? (
              <Empty icon={<Bell className="size-4" />} title="Nothing yet" body="When you sell a coin at a loss, you'll see your refund here." />
            ) : (
              data.map((n) => (
                <Link key={n.id} href={`/coin/${n.coin}`} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 border-b border-line last:border-0 hover:bg-white/[0.02]">
                  <div className="mt-0.5">{icon[n.kind]}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium truncate">{n.title}</span>
                      {!n.read && <span className="size-1.5 rounded-full bg-shield shrink-0" />}
                      <span className="ml-auto text-[11px] text-faint shrink-0">{ago(n.ts)}</span>
                    </div>
                    <div className="text-xs text-muted mt-0.5 leading-relaxed">{n.body}</div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
