# Equalize — a Solana launchpad where profits get burned and losses get refunded

Every Equalize coin is a [Meteora](https://meteora.ag) pool: a Dynamic Bonding Curve from launch, then a DAMM v2 pool
once it graduates. A coin can pair with SOL, a stablecoin, any of 120+ tokenized stocks (xStocks, Backpack stocks,
PreStocks, Tessera) or any token you paste in. Every coin starts at a **$2.5K** market cap and graduates at **$30K**,
whatever its pair.

The pool charges **3% on every buy and sell** (quote side, on the curve and after graduation). Creators and the team take
nothing. Meteora keeps its protocol share; **one treasury wallet** — the fee claimer of every pool — claims the rest and
splits it per coin:

| Half | What it does |
|---|---|
| **Equalizer** (50%) | Every time a trader sells at a profit, their net profit on the coin is added to the coin's **pot**. The Equalizer keeps buying the coin back and **burning** it until the pot is zero. No cap; it runs whenever there are fees. |
| **Insurance** (50%) | Every realized loss is refunded **100%** from the coin's insurance pool, pushed to the wallet automatically. If the pool is short — lost 500, pool has 300 — the wallet gets **half the pool (150) now**, the remaining **350 stays queued**, and the wallet is notified and paid as the pool refills. |

Everything is accounted in the coin's own quote token, so there are no conversions.

## Layout

```
packages/shared/   Policy (fees, split, Equalizer, Insurance, PnL), quote catalog, API types, brand
backend/           Node service: REST API, indexer, keeper (claim → buy back + burn → refund), SQLite
  src/chain/       Meteora DBC + DAMM v2: configs, launches, swaps, fee claims, buybacks, burns, refunds, event decoding
  src/demo/        Demo engine (same money moves, simulated in SQLite) and a market simulator with bots
web/               Next.js 16 app: explore, launch (with a live 3D coin), coin page, refunds, treasury, how it works
```

The rules live in one file, [`packages/shared/src/policy.ts`](packages/shared/src/policy.ts): market caps, the 3% fee, the
50/50 split, the Equalizer's chunk size and cadence, the Insurance partial-payment share, cooldown and dust floor, and
the optional anti-farming knobs. The backend and the UI both read from it.

## How the money moves

1. **Launch.** The backend builds Meteora's `createPoolWithFirstBuy` against the pair's DBC config (one config per
   quote, priced from its live USD price so the curve starts at $2.5K and completes at $30K). The creator signs.
2. **Trade.** Meteora charges 3% on every swap, from this site or any aggregator. The indexer reads each swap's event
   and updates the trader's average-cost position. A sell realizes PnL: net profit grows the coin's pot, net loss
   becomes (or grows) the wallet's insurance claim. Coins received by transfer carry zero cost, so they can't create
   an insurable loss.
3. **Graduate.** At $30K the curve migrates to DAMM v2 with the same 3%, 100% of LP permanently locked to the treasury.
4. **Keeper** (one serialized loop):
   - *claim* (every 10s) — claims each coin's accrued fees once ≥ $1, splits 50/50 into its Equalizer reserve and
     insurance pool;
   - *equalize* (every 15s) — spends `min(pot, reserve)` in chunks of up to $250: swaps on the coin's pool and burns
     every coin received. The pot drops by what was spent. An empty pot leaves the reserve waiting for the next profit;
   - *insure* (every 20s) — pays queued claims oldest first: in full if the pool covers them, otherwise 50% of what
     the pool holds (at most one partial per claim every 5 minutes), and notifies the wallet.

## Run it locally (demo, no chain)

Requirements: Node ≥ 22.13 (for `node:sqlite`; Node 26 works) and pnpm 10.

```bash
pnpm install
pnpm demo          # backend on :4000 — seeds ~30h of market history across pairs, then keeps trading live
pnpm dev:web       # web on :3000
```

Open http://localhost:3000 and connect the **Demo wallet** (pre-funded with SOL and $5K of every quote asset, kept in
your browser so your positions survive reloads). Launches, trades, buybacks and refunds are applied by the demo
engine; nothing is sent on-chain. Reset with `pnpm --filter @eq/backend demo:reset`.

Tests (`pnpm test`) cover the fee split, the insurance payout rule (500 owed / 300 pool → 150), the Equalizer spend
rule, average-cost PnL, every pair's config against Meteora's own `validateConfigParameters`, and a full
launch → profit → buyback/burn → loss → partial refund run on the demo engine.

## Run it on Solana

1. Copy `backend/.env.example` to `backend/.env`. Set `CLUSTER` (`devnet` or `mainnet-beta`) and a real `RPC_URL`
   (Helius, Triton…). Set `PUBLIC_URL` to where the backend is reachable (token metadata is served from it, or set
   `PINATA_JWT` to pin it to IPFS).
2. Make a new Phantom account just for the treasury and paste its private key into `TREASURY_KEY` (Phantom: Settings >
   your account > Show Private Key). Fund it with ~0.5 SOL for config rent and the keeper's transactions.
3. Optional: `pnpm --filter @eq/backend setup:configs SOL USDC NVDAX` pre-creates configs; otherwise each is created on
   the first launch for that pair. Custom pairs are paid for by the launcher's wallet.
4. `pnpm --filter @eq/backend start` and `pnpm dev:web`. The site forwards `/api/*` to the backend on :4000.

## Deploy

Dokploy with zero-downtime updates: see [docs/DOKPLOY.md](docs/DOKPLOY.md).

## Known limits — read before mainnet

- **Not exercised on a live cluster yet.** The demo engine and tests run end to end; the chain engine is type-checked
  against the Meteora SDKs (`@meteora-ag/dynamic-bonding-curve-sdk` 2.0.1, `@meteora-ag/cp-amm-sdk` 1.5.1) and its
  configs pass Meteora's validator. Run a devnet launch → trade → claim → buyback → refund cycle before mainnet.
- **Custodial treasury.** The treasury is a hot key on the backend. Whoever holds it controls every coin's buckets.
  Use a dedicated server and secret storage; consider sweeping large balances to a multisig (e.g. Squads).
- **Trusted backend.** Pots, claims and refunds are computed off-chain from public chain data — reproducible, not
  enforced on-chain.
- **Insurance farming.** 100% refunds with no cap can be farmed by colluding wallets (one profits, one loses, the loser
  is refunded). It's bounded by each coin's own pool, but not prevented. `insurancePolicy.minHoldSeconds` and
  `excludeCreator` in `policy.ts` are there if you want to tighten it.
- **Meteora's share.** About 16–20% of each 3% fee is Meteora's protocol fee; the split applies to the rest.
- **Token-2022 quotes** need a Meteora token badge; the backend marks a quote unavailable if Meteora rejects it.
- **No rate limiting** on the API yet — put it behind a proxy that has some.

Built with reference to [haiderlikesrust/rec](https://github.com/haiderlikesrust/rec) (Meteora integration and the
quote catalog).
