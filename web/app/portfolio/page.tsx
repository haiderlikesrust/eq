import type { Metadata } from "next";
import { PortfolioView } from "@/components/portfolio/PortfolioView";

export const metadata: Metadata = { title: "Portfolio & refunds" };

export default function PortfolioPage() {
  return (
    <div className="pt-8 sm:pt-12">
      <div className="mb-8">
        <div className="eyebrow mb-2">Portfolio</div>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">Your refunds</h1>
        <p className="text-sm text-muted mt-2 max-w-xl">Losses you realize are refunded 100% from each coin&apos;s insurance pool, sent to your wallet as the pool allows.</p>
      </div>
      <PortfolioView />
    </div>
  );
}
