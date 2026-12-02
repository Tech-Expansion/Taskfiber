# Deploying TaskFiber (CKB testnet)

Status: **deployed on vps229 on 2026-12-01** at https://taskfiber.texlabs.org (node WebSocket:
`taskfiber-node.texlabs.org`). The requester and worker browser flows passed there (docs/TEST_REPORT.md, "Hosted
runs"). The steps below are the ones that ran, with what was measured.

A new hostname can stay cached as missing by the local resolver for up to about 30 minutes after it is created (the
checks before the routes existed were cached). Meanwhile, test with `curl --resolve <host>:443:<ip>` and the E2E
scripts with `CHROME_ARGS="--host-resolver-rules=MAP <host> <ip>,MAP <node host> <ip>"`, the IPs from
`nslookup <host> 1.1.1.1`.

Checked before, locally on 2026-11-30 with Docker Desktop:
- `docker build -f deploy/Dockerfile -t taskfiber/app:local .` builds (image 505 MB), including the vendor check;
- the container starts with `PAYMENTS_DRIVER=fake`, the engine starts, and `/`, `/work`, `/requester`, `/admin` and
  `/api/samples` answer 200 with the cross-origin isolation headers.

The target is vps229, a host shared with other projects:
- TaskFiber runs as its own Compose project, `taskfiber`, in `/opt/taskfiber`.
- It publishes no public port. Its own Cloudflare Tunnel (`taskfiber`, not CKBolt's) carries HTTPS and WSS.
- It never touches the other projects' containers, nginx (80/443), volumes or networks.

## What runs

| Service | Image | Reachable from |
| --- | --- | --- |
| `fnn` | `ckbolt/fnn:v0.10.1`, already on vps229 (fnn's release binary). Its own keys and volume. | The WebSocket (P2P port 8228) through the node hostname. RPC 8227 on the Docker network, and on `127.0.0.1:18327` for the operator over SSH. |
| `app` | `taskfiber/app:local`, built from `deploy/Dockerfile` (516 MB on vps229) | The app hostname through the tunnel. `127.0.0.1:13200` for the operator. |
| `cloudflared` | `cloudflare/cloudflared:2026.8.2` (pinned by digest, same as CKBolt's) | Outbound only |
| `demo-fnn` (profile `demo`) | `ckbolt/fnn:v0.10.1`, its own keys and volume | The Docker network only. Plays the seeded "Demo Lab" requester's node and the simulated workers' node. |
| `tools` (profile `demo`, one-off) | `taskfiber/tools:local`, the Dockerfile's `build` stage (full source and dev tools) | Runs the seed and the simulator against the app's database volume |

Resources, set by `mem_limit` in compose.yaml:
- about 2.3 GB of RAM at most with the demo node;
- 2–3 GB of disk, for the images and the fnn stores.

vps229 had 15 GB of disk and about 4 GB of RAM free on 2026-11-30.

## Steps

1. **Tunnel (by hand).** In Cloudflare Zero Trust, create a tunnel (type Cloudflared, named `taskfiber`) and copy its
   token. Add two public hostnames to it:
   - `taskfiber.texlabs.org` → HTTP → `app:3200`;
   - `taskfiber-node.texlabs.org` → HTTP → `fnn:8228` (the zone's WebSockets setting must be on).

2. **Copy the committed code.** Only committed files, so no local secret or state can travel:

   ```sh
   git archive --format=tar.gz HEAD > taskfiber.tgz
   scp taskfiber.tgz vps229:/tmp/ && ssh vps229 'mkdir -p /opt/taskfiber && tar -xzf /tmp/taskfiber.tgz -C /opt/taskfiber'
   ```

   8.7 MB took 67 s from the operator's machine.

3. **Secrets, made on the server only** (`umask 077`; both files end up mode 600):
   - `deploy/.env`: `FNN_KEY_PASSWORD=$(openssl rand -hex 24)` and `CLOUDFLARE_TUNNEL_TOKEN=<token>`;
   - `deploy/app.env` from `deploy/app.env.example`, with `GRANT_WALLET_PRIVATE_KEY=0x$(openssl rand -hex 32)` (a new
     testnet-only wallet) and `ADMIN_TOKEN=$(openssl rand -hex 24)`.

4. **Start the node:** `docker compose -f deploy/compose.yaml up -d fnn`.
   - Its peer id is in the log: `docker compose -f deploy/compose.yaml logs fnn | grep -o 'PeerId([^)]*)'`.
   - Its funding lock is `node_info.default_funding_lock_script` on `127.0.0.1:18327`; its testnet address is that
     lock's `ckt1…` address (CCC `Address.fromScript`).
   - Put `PLATFORM_DIAL_ADDRS=/dns4/taskfiber-node.texlabs.org/tcp/443/wss/p2p/<peer id>` in `deploy/app.env`.

5. **Build and start the app:** `docker compose -f deploy/compose.yaml build app` (about 6 minutes on vps229), then
   `up -d app`. `curl 127.0.0.1:13200/api/platform` answers the node id and the dial address.

6. **Fund the node and the grant wallet** from the testnet faucet API (`POST https://faucet-api.nervos.org/claim_events`
   with `{"claim_event":{"address_hash":"ckt1…","amount":"100000"}}`, as `spikes/lib/ckb.mjs` does). 100,000 CKB
   each arrived within about 3 minutes. The grant wallet's address:

   ```sh
   docker compose -f deploy/compose.yaml --profile demo run --rm --no-deps -T tools node --input-type=module -e \
     'import {ccc} from "@ckb-ccc/core"; const s = new ccc.SignerCkbPrivateKey(new ccc.ClientPublicTestnet(), process.env.GRANT_WALLET_PRIVATE_KEY); console.log((await s.getRecommendedAddressObj()).toString()); process.exit(0)'
   ```

7. **Start the tunnel:** `docker compose -f deploy/compose.yaml up -d cloudflared`. Its log shows four
   "Registered tunnel connection" lines.

8. **Demo data.** The seed and the simulator run on the server, in the `tools` container, with `demo-fnn` as the demo
   requester's and the bots' node:
   1. `docker compose -f deploy/compose.yaml --profile demo up -d demo-fnn`, and claim 10,000 CKB for its address.
      It auto-accepts a channel with 3,000 CKB of its own (`FIBER_AUTO_ACCEPT_CHANNEL_CKB_FUNDING_AMOUNT`).
   2. From the platform node (RPC on `127.0.0.1:18327`): `connect_peer` with
      `/dns4/taskfiber-demo-fnn/tcp/8228/p2p/<demo peer id>`, then `open_channel` with the demo node's pubkey,
      `funding_amount` 3,000 CKB and `public: false`. Wait until `list_channels` shows `"state_name":"ChannelReady"`
      (it did within about 5 minutes; each side then lists 2,900 CKB, the reserve left out).
   3. `docker compose -f deploy/compose.yaml --profile demo run --rm tools npx tsx scripts/seed.ts`
   4. `docker compose -f deploy/compose.yaml --profile demo run --rm tools npx tsx scripts/simulate-workers.ts`

9. **Check from outside.**
   - `https://taskfiber.texlabs.org/api/platform` answers the node id; `/work` starts a browser node that shows
     "Node online".
   - `/api/demo/login` answers 307 with `location: /requester` (relative: LESSONS P5).
   - `node scripts/e2e/browser-requester-flow.mjs https://taskfiber.texlabs.org`
   - The worker flow needs the gold answers (test only). Dump them on the server, then pass the file:

     ```sh
     ssh vps229 'cd /opt/taskfiber && docker compose -f deploy/compose.yaml exec -T app node -e "const db = new (require(\"better-sqlite3\"))(\"/data/taskfiber.db\", { readonly: true }); console.log(JSON.stringify(Object.fromEntries(db.prepare(\"SELECT id, gold_answer FROM items WHERE gold_answer IS NOT NULL\").all().map((r) => [r.id, r.gold_answer]))))"' > gold.json
     GOLD_JSON=gold.json node scripts/e2e/browser-worker-flow.mjs https://taskfiber.texlabs.org
     ```

     Delete `gold.json` afterwards.
   - Watch `/admin` (the token is `ADMIN_TOKEN` in `deploy/app.env`).

## Operations

| Task | Command |
| --- | --- |
| Logs | `docker compose -f deploy/compose.yaml logs -f app` (JSON lines) |
| Back up the database | `docker compose -f deploy/compose.yaml exec app node -e "require('better-sqlite3')('/data/taskfiber.db').backup('/data/backup.db')"`, then copy it out |
| Back up a node | Stop it, then copy its volume (`taskfiber_fnn`, `taskfiber_demo-fnn`). It holds the channel states: never restore an old copy over a newer one. |
| Update | Copy the new committed code (step 2), then `docker compose -f deploy/compose.yaml up -d --build app`. `tar` does not delete files: first remove on the server what the update deletes (`git diff --name-only --diff-filter=D <deployed commit> HEAD`), or the build type-checks stale files (2026-12-02: `components/signal/`). |
| Let the platform fund channels in parallel | fnn funds a channel from the cells under its funding lock and cannot spend unconfirmed change, so with one big cell a second channel opened within a minute is aborted (seen on 2026-12-02; the app now retries after a minute). Give it several cells from the grant wallet: `docker compose -f deploy/compose.yaml --profile demo build tools`, then `docker compose -f deploy/compose.yaml --profile demo run --rm tools npx tsx scripts/split-platform-cells.ts --count 8 --ckb 700` (add `--dry-run` first to see the addresses and the balance). Locally: `npx tsx scripts/split-platform-cells.ts`. |
| Stop everything | `docker compose -f deploy/compose.yaml --profile demo down` (volumes stay) |
