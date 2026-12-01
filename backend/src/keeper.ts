import { CLAIM_MIN_USD, equalizerPolicy, equalizerSpend, insurancePayout, insurancePolicy } from "@eq/shared";
import { log } from "./config";
import { all, big, run, type CoinRow } from "./db";
import { Busy, Resting, now, type Engine, type Job } from "./engine";
import { lease } from "./lease";
import { claimQueue, getCoin, potRaw, recordBurn, recordFeeClaim, recordPayout, usdOf } from "./ledger";
import { quoteRow } from "./prices";

/**
 * The keeper: the treasury's three loops, the same for the demo and for Elysium.
 *  1. claim     — pull each coin's accrued 3% fees into the treasury and split them 50/50
 *  2. equalize  — while a coin's profit pot is above zero, buy the coin back with its Equalizer reserve and burn it
 *  3. insure    — refund queued losses from the coin's insurance pool, oldest first: in full when the pool covers
 *                 them, otherwise half of what the pool holds now and the rest as it refills
 */

/** True once this server is stopping for an update: finish the current coin, leave the rest to the next leader. */
const handingOver = () => lease.state === "stopping";

/**
 * What to do when a treasury move throws. On Elysium the treasury sends one transaction at a time and each takes
 * about 30 seconds to land, so "busy" is ordinary: the tick ends and the next one carries on (said once a minute).
 * Returns true when the tick should stop.
 */
let busySaidAt = 0;
function failed(what: string, e: unknown): boolean {
  if (e instanceof Resting) return false;
  if (e instanceof Busy) {
    if (Date.now() - busySaidAt > 60_000) {
      busySaidAt = Date.now();
      log(`keeper: ${e.message}`);
    }
    return true;
  }
  log(`${what}: ${(e as Error).message}`);
  return false;
}

/** USD -> raw quote units of a coin's quote, at the quote's live price. */
const usdToRaw = (c: CoinRow, usd: number) => {
  const q = quoteRow(c.quote);
  if (!q || q.usd <= 0) return 0n;
  return BigInt(Math.floor((usd / q.usd) * 10 ** q.decimals));
};

export async function claimTick(engine: Engine) {
  for (const c of all<CoinRow>("SELECT * FROM coin WHERE fees_pending != '0'")) {
    if (handingOver()) return;
    if (usdOf(c.fees_pending, c.quote) < CLAIM_MIN_USD) continue;
    try {
      const { amount, tx } = await engine.claimFees(c);
      if (amount > 0n) recordFeeClaim(c.mint, amount, now(), tx);
      // nothing claimable on-chain means the estimate is stale (already claimed elsewhere); start over
      else run("UPDATE coin SET fees_pending = '0' WHERE mint = ?", c.mint);
    } catch (e) {
      if (failed(`claim ${c.symbol}`, e)) return;
    }
  }
}

export async function equalizeTick(engine: Engine) {
  for (const row of all<CoinRow>("SELECT * FROM coin WHERE eq_reserve != '0'")) {
    if (handingOver()) return;
    const c = getCoin(row.mint)!;
    const spend = equalizerSpend({
      reserve: big(c.eq_reserve),
      pot: potRaw(c),
      maxChunk: usdToRaw(c, equalizerPolicy.maxChunkUsd),
      minChunk: usdToRaw(c, equalizerPolicy.minChunkUsd),
    });
    if (spend === 0n) continue;
    try {
      const r = await engine.buyAndBurn(c, spend, equalizerPolicy.slippageBps);
      if (r.spent > 0n) recordBurn(c.mint, r.spent, r.tokens, now(), r.tx);
    } catch (e) {
      if (failed(`equalize ${c.symbol}`, e)) return;
    }
  }
}

export async function insureTick(engine: Engine) {
  const t = now();
  for (const row of all<CoinRow>("SELECT * FROM coin WHERE ins_pool != '0'")) {
    if (handingOver()) return;
    const c = getCoin(row.mint)!;
    const queue = claimQueue(c.mint);
    if (!queue.length) continue;
    let pool = big(c.ins_pool);
    const minPayout = usdToRaw(c, insurancePolicy.minPayoutUsd);
    const items: { wallet: string; amount: bigint }[] = [];
    for (const claim of queue) {
      const owed = big(claim.loss) - big(claim.paid);
      const plan = insurancePayout(owed, pool, minPayout);
      if (!plan) continue;
      // a claim the pool can't cover gets one partial payment per cooldown, so the pool isn't paid out as dust
      if (!plan.full && claim.last_paid_at && t - claim.last_paid_at < insurancePolicy.partialCooldownSeconds) continue;
      items.push({ wallet: claim.wallet, amount: plan.amount });
      pool -= plan.amount;
      if (pool <= 0n) break;
    }
    if (!items.length) continue;
    try {
      const sent = await engine.payout(c, items);
      for (const s of sent) recordPayout(c.mint, s.wallet, s.amount, now(), s.tx);
    } catch (e) {
      if (failed(`insure ${c.symbol}`, e)) return;
    }
  }
}

/**
 * One loop for every treasury move: claims, buybacks and refunds never run at the same time, and on Elysium the
 * treasury may only have one transaction on its way at once.
 */
export const keeperJobs = (engine: Engine): Job[] => {
  const last = { claim: 0, equalize: 0, insure: 0 };
  const due = (k: keyof typeof last, seconds: number) => {
    const t = Date.now();
    if (t - last[k] < seconds * 1000) return false;
    last[k] = t;
    return true;
  };
  return [
    {
      name: "keeper",
      ms: 5_000,
      run: async () => {
        if (due("claim", 10)) await claimTick(engine);
        if (due("equalize", equalizerPolicy.tickSeconds)) await equalizeTick(engine);
        if (due("insure", insurancePolicy.tickSeconds)) await insureTick(engine);
      },
    },
  ];
};
