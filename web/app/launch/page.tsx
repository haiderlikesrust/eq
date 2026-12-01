import type { Metadata } from "next";
import { LaunchForm } from "@/components/launch/LaunchForm";

export const metadata: Metadata = { title: "Launch a coin" };

export default function LaunchPage() {
  return (
    <div className="pt-8 sm:pt-12">
      <div className="mb-8">
        <div className="eyebrow mb-2">Launch</div>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">Launch a coin</h1>
        <p className="text-sm text-muted mt-2 max-w-xl">
          On Elysium through Montra, paired with HYPE or a listed asset. Every holder is covered: profits taken out get burned back, losses get
          refunded.
        </p>
      </div>
      <LaunchForm />
    </div>
  );
}
