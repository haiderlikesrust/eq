import { serve } from "@hono/node-server";
import { api } from "./api";
import { config, log, scrub } from "./config";
import { db } from "./db";
import type { Engine, Job } from "./engine";
import { keeperJobs } from "./keeper";
import { lease, releaseLease, renewLease } from "./lease";
import { refreshPrices, seedQuotes } from "./prices";

async function main() {
  seedQuotes();
  let engine: Engine;
  /** Runs the first time this server becomes the leader (the demo seeds its market history then). */
  let onLead = async () => {};
  const extra: Job[] = [];
  if (config.demo) {
    const { DemoEngine } = await import("./demo/engine");
    const { MarketSim } = await import("./demo/sim");
    const demo = new DemoEngine();
    await demo.start();
    const sim = new MarketSim(demo);
    onLead = () => sim.seed();
    extra.push(...sim.jobs());
    engine = demo;
  } else {
    const { ChainEngine, loadTreasury } = await import("./chain/engine");
    const chain = new ChainEngine(loadTreasury(config.treasuryKey));
    // the pairs and their prices come from Montra; the snapshot stands in until it answers
    await refreshPrices().catch((e) => log(`prices: ${(e as Error).message}`));
    await chain.start();
    engine = chain;
  }

  const server = serve({ fetch: api(engine).fetch, port: config.port }, () =>
    log(`${config.demo ? "DEMO" : "Elysium"} backend on http://localhost:${config.port} · treasury ${engine.treasury}`),
  );

  // ---------------------------------------------------------------- background work (leader only)

  const timers: NodeJS.Timeout[] = [];
  let running = 0;
  let ready = false;
  for (const job of [{ name: "prices", ms: config.demo ? 15_000 : 60_000, run: refreshPrices }, ...engine.jobs(), ...keeperJobs(engine), ...extra]) {
    let busy = false;
    timers.push(
      setInterval(async () => {
        if (busy || !ready || lease.state !== "leader") return;
        busy = true;
        running++;
        try {
          await job.run();
        } catch (e) {
          log(`${job.name}: ${(e as Error).message}`);
        } finally {
          busy = false;
          running--;
        }
      }, job.ms),
    );
  }

  let leading = false;
  const heartbeat = async () => {
    const was = lease.state;
    const leader = renewLease();
    if (leader && was !== "leader") log(was === "starting" ? "leader: running background work" : "leader: took over background work");
    if (!leader && was !== "standby") log("standby: another server holds the lease; serving the API until it hands over");
    if (leader && !ready && !leading) {
      leading = true;
      running++;
      try {
        await onLead();
        ready = true;
      } finally {
        leading = false;
        running--;
      }
    }
  };
  await heartbeat().catch((e) => log(`lease: ${(e as Error).message}`));
  timers.push(setInterval(() => void heartbeat().catch((e) => log(`lease: ${(e as Error).message}`)), 2000));

  // ---------------------------------------------------------------- graceful hand-over

  /**
   * SIGTERM (Swarm stopping the old container once the new one is healthy): start no new work, let the running step
   * finish (the keeper stops between coins), release the lease so the standby takes over within ~2 s, finish open
   * requests, close the database. A step still running after 20 s keeps the lease, which then lapses after 15 s,
   * so a refund or buyback in flight is never started twice.
   */
  const shutdown = async (signal: string) => {
    if (lease.state === "stopping") return;
    log(`${signal}: handing over`);
    const wasLeader = lease.state === "leader";
    lease.state = "stopping";
    for (const t of timers) clearInterval(t);
    const deadline = Date.now() + 20_000;
    while (running > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    if (wasLeader && running === 0) releaseLease();
    setTimeout(() => process.exit(0), 5000).unref();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  // the container entrypoint asks for the same hand-over over IPC (Windows has no real SIGTERM for children)
  process.on("message", (m) => m === "shutdown" && void shutdown("shutdown"));
}

main().catch((e) => {
  console.error(e instanceof Error ? scrub(e.stack ?? e.message) : e);
  process.exit(1);
});
