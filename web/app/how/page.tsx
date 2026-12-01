import type { Metadata } from "next";
import type { ReactNode } from "react";
import { MONTRA_FEE_BPS, SUPPLY, TAX_BPS, TREASURY_FEE_BPS, equalizerPolicy, graduationMultiple, insurancePolicy } from "@eq/shared";
import { HowNav, type HowSection } from "@/components/how/HowNav";
import { BurnIcon, RefundIcon } from "@/components/icons";

export const metadata: Metadata = { title: "How it works" };

const pct = (bps: number) => `${bps / 100}%`;
const GRADUATION = `${graduationMultiple().toFixed(1)}×`;

const SECTIONS: HowSection[] = [
  { id: "fee", label: "The 3% fee" },
  { id: "equalizer", label: "Equalizer" },
  { id: "insurance", label: "Insurance" },
  { id: "curve", label: "Launch & graduation" },
  { id: "pairs", label: "Pairs" },
  { id: "chain", label: "Trading on Elysium" },
  { id: "treasury", label: "Treasury wallet" },
  { id: "faq", label: "Questions" },
  { id: "risks", label: "Risks" },
];

function Heading({ id, eyebrow, children }: { id: string; eyebrow: string; children: ReactNode }) {
  const n = SECTIONS.findIndex((s) => s.id === id) + 1;
  return (
    <div id={id} className="scroll-mt-24 pt-14 first:pt-0">
      <div className="flex items-center gap-2 text-xs text-faint">
        <span className="num">{String(n).padStart(2, "0")}</span>
        <span className="h-px w-6 bg-line" />
        <span className="eyebrow">{eyebrow}</span>
      </div>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight">{children}</h2>
    </div>
  );
}

const P = ({ children }: { children: ReactNode }) => <p className="mt-4 text-[15px] leading-relaxed text-muted [&_b]:text-fg [&_b]:font-medium">{children}</p>;

/** Numbered steps, for the flows a reader follows in order. */
function Steps({ items }: { items: { title: string; body: ReactNode }[] }) {
  return (
    <ol className="mt-5 grid gap-3 sm:grid-cols-3">
      {items.map((s, i) => (
        <li key={s.title} className="surface p-4">
          <div className="num text-xs text-faint">Step {i + 1}</div>
          <div className="mt-1.5 text-[14px] font-medium">{s.title}</div>
          <div className="mt-1 text-[13px] leading-relaxed text-muted">{s.body}</div>
        </li>
      ))}
    </ol>
  );
}

/** The rules, as label / value rows. */
function Rules({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="mt-5 well divide-y divide-line text-[13px]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-6 px-4 py-2.5">
          <dt className="text-faint">{label}</dt>
          <dd className="text-right text-fg num">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Glance() {
  const items = [
    { icon: null, title: `${pct(TAX_BPS)} on every trade`, body: "Buys and sells, before and after graduation." },
    { icon: <BurnIcon className="size-5 text-burn" />, title: "Half burns profits", body: "Fees buy the coin back and burn it while winners sit on profit." },
    { icon: <RefundIcon className="size-5 text-shield" />, title: "Half refunds losses", body: "100% of realized losses, no cap, sent automatically." },
    { icon: null, title: `Graduates at ${GRADUATION}`, body: "Of its opening price. The whole supply is locked in the coin's pool from the first block." },
  ];
  return (
    <div className="mt-8 rounded-[20px] border border-line bg-line grid grid-cols-1 sm:grid-cols-2 gap-px overflow-hidden">
      {items.map((it) => (
        <div key={it.title} className="bg-elev p-5">
          <div className="flex items-center gap-2">
            {it.icon}
            <div className="text-[15px] font-medium num">{it.title}</div>
          </div>
          <div className="mt-1 text-[13px] text-muted leading-relaxed">{it.body}</div>
        </div>
      ))}
    </div>
  );
}

function FeeFlow() {
  return (
    <svg viewBox="0 0 720 220" className="w-full h-auto" role="img" aria-label="Fee flow: 3% fee, Montra's share, then 50/50 to Equalizer and Insurance">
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
        <text x="330" y="125" textAnchor="middle" fill="#a1a1aa" fontSize="12">claims {pct(TREASURY_FEE_BPS)} of the trade</text>
        <text x="202" y="72" textAnchor="middle" fill="#63636b" fontSize="11">Montra keeps {pct(MONTRA_FEE_BPS)}</text>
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
    <div className="well overflow-x-auto mt-5">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line">
            {["Example: lost 500, pool holds 300", "Pool after", "Sent to you", "Still owed"].map((h, i) => (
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

const FAQ: [string, ReactNode][] = [
  ["Do I have to claim my refund?", "No. Refunds are sent to your wallet automatically, and you get a notification each time."],
  ["What if the insurance pool is empty?", "Your claim waits in the queue and is paid, oldest first, as the coin's fees refill the pool."],
  ["Do trades made on Montra or other apps count?", "Yes. The 3% is charged by the coin's pool itself, so every trade pays it and every trade is tracked."],
  ["What do I need to trade?", "An EVM wallet such as MetaMask or Rabby, and HYPE on Elysium for the trade and its gas. Montra's bridge brings HYPE over from HyperEVM."],
  ["Does the creator earn from the fee?", "No. Creators and the team take 0%. The whole treasury share goes to the Equalizer and Insurance."],
  ["What about coins someone sent me?", "They have zero cost, so selling them counts as profit (it feeds the pot) and can never create an insurable loss."],
  ["Is there a limit on the pot or on refunds?", "No. The pot grows with every profit taken, and refunds cover 100% of the loss however large it is."],
];

export default function HowPage() {
  return (
    <div className="pt-10 sm:pt-14">
      <div className="max-w-[760px]">
        <div className="eyebrow mb-2">How it works</div>
        <h1 className="text-3xl sm:text-[44px] leading-[1.08] font-semibold tracking-tight">Profits get burned. Losses get refunded.</h1>
        <p className="text-[15px] text-muted mt-4 leading-relaxed">
          Equalize is a launchpad on Elysium, built on Montra, where a coin&apos;s own trading fees work for the people trading it. Every coin is a
          standard Montra token in its own pool, and every move the fee wallet makes is public on-chain.
        </p>
      </div>
      <Glance />

      <div className="mt-14 grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-6 lg:gap-14">
        <HowNav sections={SECTIONS} />
        <article className="min-w-0 max-w-[760px]">
          <Heading id="fee" eyebrow="Where the money comes from">The 3% fee</Heading>
          <P>
            Every buy and every sell pays <b>{pct(TAX_BPS)}</b>, charged by the coin&apos;s pool in the asset it is paired with. Montra keeps{" "}
            <b>{pct(MONTRA_FEE_BPS)}</b> of the trade. The other <b>{pct(TREASURY_FEE_BPS)}</b> is the pool&apos;s creator share, which every Equalize coin
            points at the treasury when it launches. The treasury claims it and splits it <b>50/50</b> for each coin.
          </P>
          <div className="surface p-4 sm:p-6 mt-5">
            <FeeFlow />
          </div>
          <Rules
            rows={[
              ["Fee on every buy and sell", pct(TAX_BPS)],
              ["Montra's share", `${pct(MONTRA_FEE_BPS)} of the trade`],
              ["Claimed by the treasury", `${pct(TREASURY_FEE_BPS)} of the trade`],
              ["Creator and team", "0%"],
              ["Split of the treasury's part", "50% Equalizer · 50% Insurance"],
            ]}
          />
          <P>
            Far past graduation, at 142.6× the opening price, Montra&apos;s pools start paying 0.5% of each trade to the pool&apos;s liquidity (Montra
            calls this part experimental). The fee stays {pct(TAX_BPS)}. The locked supply is nearly all of that liquidity, and its share comes back:
            to the treasury on buys, and burned on sells.
          </P>

          <Heading id="equalizer" eyebrow="Half the fee">The Equalizer burns what winners take out</Heading>
          <P>
            Every wallet&apos;s position is tracked at average cost. When a trader sells for more than they paid, their <b>net profit</b> is added to the
            coin&apos;s <b>pot</b>. The Equalizer spends its half of the fees buying the coin back and <b>burning</b> it until the pot is zero.
          </P>
          <Steps
            items={[
              { title: "A trader takes profit", body: "Bought at $100, sold for $160: the $60 profit goes into the pot." },
              { title: "Fees buy the coin back", body: `Every ${equalizerPolicy.tickSeconds}s, in chunks of up to $${equalizerPolicy.maxChunkUsd}, from the Equalizer's half of the fees.` },
              { title: "Every coin bought is burned", body: "Supply goes down and the pot drops by what was spent, until it's back to zero." },
            ]}
          />
          <Rules
            rows={[
              ["Pot limit", "None"],
              ["Checks", `every ${equalizerPolicy.tickSeconds} seconds`],
              ["Largest single buyback", `$${equalizerPolicy.maxChunkUsd}`],
              ["When the pot is empty", "Fees wait for the next profit"],
            ]}
          />

          <Heading id="insurance" eyebrow="The other half">Insurance refunds what traders lose</Heading>
          <P>
            Sell for less than you paid and your <b>net realized loss</b> on the coin, fees included, is refunded <b>100%</b> from the coin&apos;s
            insurance pool. There is no cap and nothing to claim.
          </P>
          <Steps
            items={[
              { title: "You sell at a loss", body: "The loss is queued as your claim, behind older claims on the same coin." },
              { title: "The pool pays", body: `In full if it can. If not, ${insurancePolicy.partialShareBps / 100}% of what it holds right now.` },
              { title: "The rest follows", body: `As fees refill the pool, at most one partial every ${insurancePolicy.partialCooldownSeconds / 60} minutes, until you're whole.` },
            ]}
          />
          <QueueExample />

          <Heading id="curve" eyebrow="One pool for life">Launch and graduation</Heading>
          <P>
            Every coin has a fixed supply of <b>{SUPPLY.toLocaleString()}</b>. At launch all of it is placed in the coin&apos;s own pool on Montra and
            locked there for good. There is no bonding curve to finish and nothing ever migrates: the pool a coin launches in is its market for life.
          </P>
          <P>
            Montra sets the market cap a pool opens at for each pair, and the launch form shows it. A coin <b>graduates at {GRADUATION}</b> its opening
            price. Graduation is a milestone, not an event: the coin keeps trading in the same pool, and the {pct(TAX_BPS)} keeps funding both halves.
          </P>
          <Rules
            rows={[
              ["Supply in the pool at launch", "100%, locked"],
              ["Half the supply bought", "at 4× the opening price"],
              ["Graduation", `${GRADUATION} the opening price`],
              ["Lowest price a sale can reach", "the opening price"],
            ]}
          />

          <Heading id="pairs" eyebrow="What a coin trades against">Pairs</Heading>
          <P>
            Pair a coin with <b>HYPE</b>, or with an asset Montra lists: stock tokens such as NVIDIA, the S&amp;P 500 and the Nasdaq, leveraged
            tokens, KNTQ and MONTRA. Montra decides the list. Fees, burns and refunds all stay in the pair&apos;s own asset, so a loss on a HYPE pair
            is refunded in HYPE.
          </P>

          <Heading id="chain" eyebrow="What to expect">Trading on Elysium</Heading>
          <P>
            Elysium is a new chain that settles to HyperEVM, and gas is paid in HYPE. Transactions reach it through a bridge, so a trade runs about{" "}
            <b>30 seconds</b> after you confirm it, and a wallet sends one at a time. The first sale of a coin is two confirmations: a one-time
            approval, then the sale.
          </P>
          <Steps
            items={[
              { title: "Get HYPE on Elysium", body: "Bring HYPE to HyperEVM, then deposit it with Montra's bridge. It usually arrives in under a minute." },
              { title: "Confirm in your wallet", body: "The site adds the Elysium network to your wallet the first time you trade." },
              { title: "Wait for it to land", body: "The site follows the transaction and updates when it runs. Your slippage setting is what protects the price." },
            ]}
          />

          <Heading id="treasury" eyebrow="Where the money sits">One treasury wallet</Heading>
          <P>
            A single wallet claims the fees of every pool, runs every coin&apos;s buybacks and burns, and sends every refund. Each coin&apos;s pot, reserve
            and pool are accounted separately, so one coin can never spend another&apos;s money. It sends one transaction at a time and each takes about
            30 seconds to land, so buybacks and refunds go out in a steady queue. The address is on the Treasury page for anyone to audit.
          </P>

          <Heading id="faq" eyebrow="Questions">Common questions</Heading>
          <div className="mt-5 divide-y divide-line border-y border-line">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium">
                  {q}
                  <span className="text-faint transition-transform group-open:rotate-45 text-lg leading-none">+</span>
                </summary>
                <p className="mt-2 text-[14px] leading-relaxed text-muted">{a}</p>
              </details>
            ))}
          </div>

          <Heading id="risks" eyebrow="Before you trade">Risks</Heading>
          <ul className="mt-5 space-y-2.5 text-[14px] leading-relaxed text-muted">
            {[
              "Refunds only come from the coin's own insurance pool. A coin that trades little has little to refund with, so claims wait.",
              "The treasury is a hot wallet run by the backend. Whoever holds its key controls the funds.",
              "Coordinated wallets can try to farm the insurance pool. It's limited by what each coin's fees put in, but not prevented.",
              "Elysium is new. Its operators can still change, pause or reset it, and moving HYPE back out to HyperEVM takes about a day.",
              "Meme coins are extremely risky. Nothing here is financial advice.",
            ].map((r) => (
              <li key={r} className="flex gap-3">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-down" />
                {r}
              </li>
            ))}
          </ul>
        </article>
      </div>
    </div>
  );
}
