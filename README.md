# Equalize — a launchpad where profits get burned and losses get refunded

Equalize runs on **Elysium** (Kinetiq's rollup, settling to HyperEVM) through the [Montra](https://montramarkets.xyz/docs)
launchpad. Every Equalize coin is a standard Montra token: an ownerless ERC-20 in its own Uniswap v4 pool, with its
whole supply locked in that pool from the first block. There is no bonding curve and nothing migrates. A coin pairs
with HYPE or an asset Montra lists (stock tokens, leveraged tokens, KNTQ, MONTRA).

The pool charges **3% on every buy and sell**. Creators and the team take nothing. Montra keeps 0.4% of the trade; the
other 2.6% is the pool's creator share, which every Equalize coin points at **one treasury wallet** when it launches.
The treasury claims it and splits it per coin:

| Half | What it does |
|---|---|
| **Equalizer** (50%) | Every time a trader sells at a profit, their net profit on the coin is added to the coin's **pot**. The Equalizer keeps buying the coin back and **burning** it until the pot is zero. No cap; it runs whenever there are fees. |
| **Insurance** (50%) | Every realized loss is refunded **100%** from the coin's insurance pool, pushed to the wallet automatically. If the pool is short — lost 500, pool has 300 — the wallet gets **half the pool (150) now**, the remaining **350 stays queued**, and the wallet is notified and paid as the pool refills. |

Everything is accounted in the coin's own pair, so there are no conversions.

## What Montra fixes

- **Where a pool opens.** Each pair has its own opening market cap (about $2.8K for HYPE at $66), set by Montra's
  launch row for that pair. The launch form shows the live figure.
- **Where it graduates.** 16.77× the opening price. Graduation is a line in the pool: nothing moves and no fee changes.
- **The pairs.** HYPE plus the assets Montra lists. There are no custom pairs.

## Layout

```
packages/shared/   Policy (fees, split, Equalizer, Insurance, PnL), pair catalog, chain constants, API types
backend/           Node service: REST API, indexer, keeper (claim → buy back + burn → refund), SQLite
  src/chain/       Elysium: Montra launches and swaps, the indexer, and the treasury's own transactions
  src/demo/        Demo engine (same money moves, simulated in SQLite) and a market simulator with bots
web/               Next.js 16 app: explore, launch, coin page, refunds, treasury, how it works
```

The rules live in one file, [`packages/shared/src/policy.ts`](packages/shared/src/policy.ts): the 3% fee, the 50/50
split, the Equalizer's chunk size and cadence, the Insurance partial-payment share, cooldown and dust floor, and the
optional anti-farming knobs. The backend and the UI both read from it.

## How the money moves

1. **Launch.** The backend builds one call to Montra's factory (`launch`) on the pair's 3% row, with
   `feeRecipients = [treasury]`. The creator signs it; an optional first buy runs inside the same transaction.
2. **Trade.** Trades go through Montra's router (`swapExactIn`); the 3% is charged by the pool whatever router a trade
   comes through. The indexer finds Equalize's pools by their fee recipient and reads each swap from the pool
   manager's `Swap` and the hook's `FeeAccrued`, then updates the trader's average-cost position. A sell realizes PnL:
   net profit grows the coin's pot, net loss becomes (or grows) the wallet's insurance claim. Coins received by
   transfer carry zero cost, so they can't create an insurable loss.
3. **Keeper** (one serialized loop):
   - *claim* — claims each coin's accrued fees once ≥ $1 (`hook.claim`), splits 50/50 into its Equalizer reserve and
     insurance pool;
   - *equalize* — spends `min(pot, reserve)` in chunks of $1 to $250: swaps on the coin's pool, then burns every coin
     received (`token.burn`). The pot drops by what was spent. An empty pot leaves the reserve waiting;
   - *insure* — pays queued claims oldest first: in full if the pool covers them, otherwise 50% of what the pool holds
     (at most one partial per claim every 5 minutes), and notifies the wallet.

### Sending on Elysium

Transactions reach Elysium through the rollup's inbox on HyperEVM. [Montra's RPC](https://montramarkets.xyz/docs/rpc)
posts them there; it carries Montra's own transactions and plain HYPE transfers, which is everything Equalize sends.
A send lands about 30 seconds later, and an account may only have one on its way at a time. So:

- the treasury sends one transaction at a time, and writes each to a journal in the database before sending it. A
  server that stops or restarts mid-send finds out how the transaction ended before it sends anything else, and the
  ledger records each transaction once, so a buyback or a refund is never repeated;
- Montra's RPC limits an account to 10 sends a minute and 1,500 a day, of which 600 may be burns, refunds and
  approvals. A busy day queues; nothing is lost.

## Run it locally (demo, no chain)

Requirements: Node ≥ 22.13 (for `node:sqlite`; Node 26 works) and pnpm 10.

```bash
pnpm install
pnpm demo          # backend on :4000 — seeds ~30h of market history across pairs, then keeps trading live
pnpm dev:web       # web on :3000
```

Open http://localhost:3000 and connect the **Demo wallet** (pre-funded with HYPE and $5K of every other pair, kept in
your browser so your positions survive reloads). Launches, trades, buybacks and refunds are applied by the demo
engine with the same pool math; nothing is sent on-chain. Reset with `pnpm --filter @eq/backend demo:reset`.

Tests (`pnpm test`) cover the fee split, the insurance payout rule (500 owed / 300 pool → 150), the Equalizer spend
rule, average-cost PnL, the pool math against the figures Montra publishes, the launch call's encoding, and a full
launch → profit → buyback/burn → loss → partial refund run on the demo engine.

## Run it on Elysium

1. Copy `backend/.env.example` to `backend/.env`.
2. Make a new wallet just for the treasury (MetaMask or Rabby), export its private key and paste it into
   `TREASURY_KEY`. Send it about 0.1 HYPE **on Elysium** for gas ([how to get HYPE there](https://montramarkets.xyz/docs/elysium)).
3. Set `PUBLIC_URL` to where the site is reachable (coin metadata and images are served from it; set `PINATA_JWT` to
   pin metadata to IPFS instead).
4. `pnpm --filter @eq/backend start` and `pnpm dev:web`. The site forwards `/api/*` to the backend on :4000.

There is nothing else to configure: the RPC, the contracts (read from Montra's registry), the pairs and their prices
(from Montra's API) need no keys.

Optional: set `RPC_URL` to an RPC of your own. The server then reads through it, and sends the treasury's transactions
through it too if it is a Montra RPC. Any other Elysium node is only read from: sends still go through Montra's public
RPC, which is what carries them into the rollup. Browsers and wallets keep using Montra's public RPC, so a key in the
URL never leaves the server.

## Deploy

Dokploy with zero-downtime updates: see [docs/DOKPLOY.md](docs/DOKPLOY.md).

## Known limits — read before real money

- **The treasury's own transactions have not run on Elysium yet.** Reads are checked against the live chain: the
  indexer reproduces Montra's own index of a real pool trade for trade (amounts, fees, traders), and launches, quotes
  and swaps build and simulate. Claim, buyback, burn and refund need a funded treasury to run, and Montra documents no
  testnet. Launch one coin with a small first buy and watch a full claim → buyback → burn → refund cycle first.
- **Elysium is new.** Its operators can still change, pause or reset it, and withdrawing to HyperEVM takes about a day.
- **Montra's services.** Sends go through Montra's RPC, and pairs and USD prices come from Montra's API. If either is
  down, trading and the keeper wait.
- **Custodial treasury.** The treasury is a hot key on the backend. Whoever holds it controls every coin's buckets.
  It also pays gas from the same HYPE it holds for HYPE-paired coins, so keep a small float on top.
- **Trusted backend.** Pots, claims and refunds are computed off-chain from public chain data — reproducible, not
  enforced on-chain.
- **Insurance farming.** 100% refunds with no cap can be farmed by colluding wallets (one profits, one loses, the loser
  is refunded). It's bounded by each coin's own pool, but not prevented. `insurancePolicy.minHoldSeconds` and
  `excludeCreator` in `policy.ts` are there if you want to tighten it.
- **Past 142.6× the opening price** Montra's pools pay 0.5% of each trade to liquidity (experimental on Montra's
  side). The treasury's part is then 2.1% of the trade, plus what the locked supply earns on buys.
- **No rate limiting** on the API yet — put it behind a proxy that has some.
