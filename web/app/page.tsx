import { Explorer } from "@/components/home/Explorer";
import { Hero } from "@/components/home/Hero";
import { HowStrip } from "@/components/home/HowStrip";
import { LiveTicker } from "@/components/home/LiveTicker";
import { StatStrip } from "@/components/home/StatStrip";

export default function Home() {
  return (
    <div className="space-y-10 sm:space-y-12">
      <Hero />
      <StatStrip />
      <LiveTicker />
      <Explorer />
      <div className="pt-8">
        <HowStrip />
      </div>
    </div>
  );
}
