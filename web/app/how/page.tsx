import { Coins, Flame, GraduationCap, Layers, ShieldCheck, TriangleAlert, Vault } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import {
  GRADUATION_MCAP_USD,
  METEORA_PROTOCOL_SHARE_BPS,
  START_MCAP_USD,
  SUPPLY,
  TAX_BPS,
  equalizerPolicy,
  insurancePolicy,
  treasuryShareBps,
} from "@eq/shared";

export const metadata: Metadata = { title: "How it works" };

function Section({ icon, tone, title, children }: { icon: ReactNode; tone: string; title: string; children: ReactNode }) {
  return (
    <section className="surface p-5 sm:p-7">
      <div className="flex items-center gap-3">
        <div className={`grid place-items-center size-9 rounded-xl ${tone}`}>{icon}</div>
        <h2 className="text-lg font-medium tracking-tight">{title}</h2>
      </div>
      <div className="mt-4 space-y-3 text-[14px] leading-relaxed text-muted [&_b]:text-fg [&_b]:font-medium">{children}</div>
    </section>
  );
}

function FeeFlow() {
  const share = treasuryShareBps(true) / 100;
  return (
    <svg viewBox="0 0 720 220" className="w-full h-auto" role="img" aria-label="Fee flow: 3% fee, Meteora's share, then 50/50 to Equalizer and Insurance">
      <defs>
        <linearGradient id="ff-burn" x1="0" x2="1"><stop offset="0" stopColor="#ff7a3d" stopOpacity="0.6" /><stop offset="1" stopColor="#ff7a3d" /></linearGradient>
        <linearGradient id="ff-shield" x1="0" x2="1"><stop offset="0" stopColor="#5eead4" stopOpacity="0.6" /><stop offset="1" stopColor="#5eead4" /></linearGradient>
      </defs>
      <g fontFamily="var(--font-geist-sans)" fontSize="13">
        <rect x="10" y="80" width="150" height="60" rx="14" fill="#15151a" stroke="rgba(255,255,255,0.1)" />
        <text x="85" y="106" textAnchor="middle" fill="#f4f4f5" fontWeight="500">Every trade</text>
        <text x="85" y="125" textAnchor="middle" fill="#a1a1aa" fontSize="12">pays {TAX_BPS / 100}%</text>

        <rect x="245" y="80" width="170" height="60" rx="14" fill="#15151a" stroke="rgba(255,255,255,0.1)" />
        <text x="330" y="106" textAnchor="middle" fill="#f4f4f5" fontWeight="500">Treasury wallet</text>
        <text x="330" y="125" textAnchor="middle" fill="#a1a1aa" fontSize="12">claims ~{share}% of the fee</text>
        <text x="202" y="72" textAnchor="middle" fill="#63636b" fontSize="11">Meteora keeps {METEORA_PROTOCOL_SHARE_BPS / 100}% (less referral)</text>
        <path d="M160 110 H245" stroke="rgba(255,255,255,0.25)" strokeWidth="1.5" />

        <rect x="520" y="20" width="190" height="64" rx="14" fill="rgba(255,122,61,0.08)" stroke="rgba(255,122,61,0.35)" />
        <text x="615" y="47" textAnchor="middle" fill="#ff7a3d" fontWeight="500">Equalizer · 50%</text>
        <text x="615" y="66" textAnchor="middle" fill="#a1a1aa" fontSize="12">buy back + burn the pot</text>

        <rect x="520" y="136" width="190" height="64" rx="14" fill="rgba(94,234,212,0.07)" stroke="rgba(94,234,212,0.3)" />
        <text x="615" y="163" textAnchor="middle" fill="#5eead4" fontWeight="500">Insurance · 50%</text>
        <text x="615" y="182" textAnchor="middle" fill="#a1a1aa" fontSize="12">refund realized losses</text>

        <path d="M415 100 C470 100 470 52 520 52" stroke="url(#ff-burn)" strokeWidth="2" fill="none" />
        <path d="M415 120 C470 120 470 168 520 168" stroke="url(#ff-shield)" strokeWidth="2" fill="none" />
      </g>
    </svg>
  );
}

function QueueExample() {
  const rows = [
    { step: "You sell at a loss", pool: "300", paid: "—", owed: "500", note: "Your 500 loss is queued" },
    { step: "Pool can't cover it", pool: "150", paid: "150", owed: "350", note: "Half the pool is sent now" },
    { step: "Fees refill the pool", pool: "420", paid: "—", owed: "350", note: "More trading, more fees" },
    { step: "Pool covers the rest", pool: "70", paid: "350", owed: "0", note: "Paid in full" },
  ];
  return (
    <div className="well overflow-hidden mt-2">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line">
            {["", "Pool after", "Sent to you", "Still owed"].map((h, i) => (
              <th key={h} className={`eyebrow font-medium py-2.5 px-4 ${i ? "text-right" : "text-left"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.step} className="border-b border-line last:border-0">
              <td className="py-2.5 px-4">
                <div className="text-fg">{r.step}</div>
                <div className="text-xs text-faint">{r.note}</div>
              </td>
              <td className="py-2.5 px-4 text-right num">{r.pool}</td>
              <td className="py-2.5 px-4 text-right num text-shield">{r.paid}</td>
              <td className="py-2.5 px-4 text-right num text-gold">{r.owed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function HowPage() {
  return (
    <div className="pt-8 sm:pt-12 max-w-[880px]">
      <div className="eyebrow mb-2">How it works</div>
      <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">Profits get burned. Losses get refunded.</h1>
      <p className="text-[15px] text-muted mt-3 max-w-2xl leading-relaxed">
        Equalize is a launchpad on Meteora where a coin&apos;s own trading fees work for the people trading it. There&apos;s no custom program to trust
        with the pools: every coin is a standard Meteora pool, and the fee wallet&apos;s moves are public on-chain.
      </p>

      <div className="surface p-4 sm:p-6 mt-8">
        <FeeFlow />
      </div>

      <div className="mt-6 space-y-4">
        <Section icon={<Coins className="size-4" />} tone="bg-white/[0.05] text-fg" title="The fee">
          <p>
            Every buy and every sell pays <b>{TAX_BPS / 100}%</b>, charged by the Meteora pool itself on the quote side — on the bonding curve and after
            graduation, whether the trade comes from this site, Jupiter or anywhere else. Creators and the team take <b>0%</b>.
          </p>
          <p>
            Meteora keeps its protocol share ({METEORA_PROTOCOL_SHARE_BPS / 100}% of the fee, a little less on trades made here because the treasury is the
            referral). The treasury claims the rest and splits it <b>50/50</b> per coin, in that coin&apos;s own quote token.
          </p>
        </Section>

        <Section icon={<Flame className="size-4" />} tone="bg-burn-soft text-burn" title="The Equalizer">
          <p>
            Every wallet&apos;s position is tracked at average cost. When a trader sells for more than they paid, their <b>net profit</b> on the coin is
            added to the coin&apos;s <b>pot</b>. The pot is what winners have taken out of the chart.
          </p>
          <p>
            The Equalizer spends its half of the fees buying the coin back and <b>burning</b> every coin it buys, until the pot is back to zero. It checks
            every {equalizerPolicy.tickSeconds}s and buys in chunks of up to ${equalizerPolicy.maxChunkUsd}, so it keeps buying steadily. There&apos;s
            <b> no cap</b>: the pot can grow as large as traders&apos; profits, and the Equalizer runs as long as there are fees. When the pot is empty,
            fees wait in the reserve for the next profit taken.
          </p>
        </Section>

        <Section icon={<ShieldCheck className="size-4" />} tone="bg-shield-soft text-shield" title="Insurance">
          <p>
            Sell for less than you paid and your <b>net realized loss</b> on the coin (fees included) is refunded <b>100%</b>, with no cap, from the
            coin&apos;s insurance pool. Refunds are sent to your wallet automatically: there is nothing to claim.
          </p>
          <p>
            Claims are paid oldest first. If the pool covers what you&apos;re owed, you&apos;re paid in full. If it can&apos;t, you get{" "}
            <b>{insurancePolicy.partialShareBps / 100}% of what the pool holds</b> right away and the rest stays queued; as fees refill the pool you
            keep receiving payments (at most one partial every {insurancePolicy.partialCooldownSeconds / 60} minutes) until it&apos;s covered. You get a
            notification each time.
          </p>
          <QueueExample />
        </Section>

        <Section icon={<GraduationCap className="size-4" />} tone="bg-gold/10 text-gold" title="The curve">
          <p>
            Every coin has a fixed supply of {SUPPLY.toLocaleString()} and starts at a <b>${START_MCAP_USD.toLocaleString()}</b> market cap on a Meteora
            Dynamic Bonding Curve. At <b>${GRADUATION_MCAP_USD.toLocaleString()}</b> the curve completes and migrates to a Meteora DAMM v2 pool. 100% of
            that liquidity is permanently locked to the treasury, so the 3% keeps funding both halves forever.
          </p>
        </Section>

        <Section icon={<Layers className="size-4" />} tone="bg-white/[0.05] text-fg" title="Any pair">
          <p>
            Pair a coin with SOL, a stablecoin (USDC, USDT, EURC…), a tokenized stock (xStocks, Backpack stocks), a pre-IPO token (PreStocks,
            Tessera) or any token you paste in. Each quote gets its own Meteora config, priced from its live USD price, so every coin starts at $2.5K and
            graduates at $30K whatever it&apos;s paired with. Fees, burns and refunds all stay in that quote token.
          </p>
        </Section>

        <Section icon={<Vault className="size-4" />} tone="bg-white/[0.05] text-fg" title="One treasury wallet">
          <p>
            A single wallet is the fee claimer of every pool. It claims fees, runs every coin&apos;s buybacks and burns, and sends every refund. Its
            address is shown on the Treasury page so anyone can audit it on Solscan; each coin&apos;s pot, reserve and pool are tracked separately.
          </p>
        </Section>

        <Section icon={<TriangleAlert className="size-4" />} tone="bg-down-soft text-down" title="The honest part">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Refunds only ever come from the coin&apos;s own insurance pool. A coin that trades little has little to refund with; claims wait.</li>
            <li>The treasury is a hot wallet run by the backend. Whoever holds its key controls the funds.</li>
            <li>Coins received by transfer have zero cost basis, so they can&apos;t create an insurable loss.</li>
            <li>Coordinated wallets can try to farm the insurance pool. It&apos;s bounded by what each coin&apos;s fees put in, but not prevented.</li>
            <li>Meme coins are extremely risky. Nothing here is financial advice.</li>
          </ul>
        </Section>
      </div>
    </div>
  );
}
