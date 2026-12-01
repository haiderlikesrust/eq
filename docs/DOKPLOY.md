# Deploy on Dokploy (zero-downtime updates)

One Docker image ([`Dockerfile`](../Dockerfile)) runs the site (port 3000) and the backend side by side. The site
forwards `/api/*` and `/uploads/*` to the backend, so everything is on one domain. State lives in SQLite on a volume.

| Dokploy | Value |
|---|---|
| Service | **Application** (not Compose), built from the `Dockerfile` |
| Volume `equalize-data` → `/app/data` | Database and uploaded images. **Required**, or every update starts empty |
| Volume `equalize-static` → `/app/web/.next/static` | Scripts of current and earlier builds, so open pages keep working |
| Container port | `3000` |

## What happens on an update

1. Dokploy builds the new image while the old version keeps serving. A failed build changes nothing.
2. The new container starts and serves right away, but waits on **standby** for the keeper (fee claims, buybacks,
   refunds, indexer). Only one server runs it, the holder of a lease in the database. Standby counts as healthy.
3. Swarm stops the old container. It finishes the coin it's on, releases the lease, and the new one takes over
   within 2 seconds. If the old one dies instead, the lease lapses after 15 seconds and the new one takes over anyway.
4. If the new version isn't healthy within a minute, Swarm rolls back.

## Set up

1. **Create Service → Application**, name `equalize`. Provider GitHub, `haiderlikesrust/eq`, branch `main`.
   Build Type **Dockerfile**, Dockerfile Path `Dockerfile`, Docker Context Path `.`.
2. **Environment:** paste [`deploy/dokploy.env.example`](../deploy/dokploy.env.example) and set `PUBLIC_URL`. Keep
   `DEMO=1` for the first deploy. `TREASURY_KEY` is a runtime variable: never put it in Build-time Arguments.
3. **Advanced → Volumes:** two Volume Mounts, `equalize-data` at `/app/data` and `equalize-static` at
   `/app/web/.next/static`.
4. **Domains:** your domain, path `/`, container port `3000`, HTTPS with Let's Encrypt.
5. **Advanced → Cluster Settings:**
   - Replicas: `1`.
   - Update Config:
     ```json
     { "Parallelism": 1, "Delay": 0, "FailureAction": "rollback", "Monitor": 60000000000, "MaxFailureRatio": 0, "Order": "start-first" }
     ```
   - Rollback Config:
     ```json
     { "Parallelism": 1, "Delay": 0, "FailureAction": "pause", "Monitor": 60000000000, "MaxFailureRatio": 0, "Order": "start-first" }
     ```
   - Health Check (the same one is in the image):
     ```json
     { "Test": ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"], "Interval": 5000000000, "Timeout": 3000000000, "StartPeriod": 60000000000, "Retries": 3 }
     ```
   - Stop Grace Period, if your Dokploy shows it: `30000000000` (30 s). Durations are in nanoseconds.
6. **Deploy**, then open `https://your-domain/api/health`: `"ok": true`, `"state": "leader"`.
7. Optional: turn on **Autodeploy** so every push to `main` deploys the same way.

## Check an update

Leave this running while you click Deploy. It should print only `200`:

```bash
while true; do curl -s -o /dev/null -w '%{http_code} %{time_total}s\n' https://your-domain/api/stats; sleep 0.5; done
```

The new container logs `standby: another server holds the lease`, then `leader: took over background work`.

## Go live on Elysium

Set `DEMO=` (empty) and `TREASURY_KEY` (a new EVM wallet's private key, with about 0.1 HYPE on Elysium for gas), and
redeploy. Nothing else is needed: the RPC, Montra's contracts, the pairs and their prices need no keys. A wrong or
missing key stops the new version from starting, so the update rolls back and the old version keeps running.

To use an RPC of your own, set `RPC_URL`. The server reads through it, and sends through it too if it is a Montra
RPC; with any other Elysium node the treasury's transactions still go through Montra's public RPC (the start log says
which). Browsers and wallets keep using Montra's public RPC, so a key in the URL never leaves the server. It is
checked at start: anything that isn't an Elysium RPC (a leftover Solana `RPC_URL`, say) stops the new version from
starting, the same way a wrong key does.

The real market keeps its own database (`elysium.db`), separate from the demo's. Launch one coin with a small first
buy and watch a full claim → buyback → burn → refund cycle on the Treasury page before announcing anything.

If a treasury transaction is on its way when you deploy, the new server waits for it to land before sending anything
else: each one is written to the database before it is sent.

## Rules

- **Keep one replica.**
- **Database changes must be additive** (add columns, don't rename or drop them): during a hand-over or after a
  rollback, the other version runs against the new schema.
- **Changing a setting needs a redeploy**, which goes through the same hand-over.
