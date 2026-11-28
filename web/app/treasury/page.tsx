import type { Metadata } from "next";
import { TreasuryView } from "@/components/treasury/TreasuryView";

export const metadata: Metadata = { title: "Treasury" };

export default function TreasuryPage() {
  return (
    <div className="pt-8 sm:pt-12">
      <div className="mb-8">
        <div className="eyebrow mb-2">Treasury</div>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">Where every fee goes</h1>
        <p className="text-sm text-muted mt-2 max-w-xl">One wallet controls the fees of every coin. Here&apos;s everything it has bought back, burned and refunded.</p>
      </div>
      <TreasuryView />
    </div>
  );
}
