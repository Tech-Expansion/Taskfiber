# Deploying TaskFiber (CKB testnet)

Status: **written, not run on the server yet.** It was decided on 2026-11-30 to deploy only once two Cloudflare
hostnames exist. Every step below is to be checked on the first real deploy and corrected here.

Checked locally on 2026-11-30 with Docker Desktop:
- `docker build -f deploy/Dockerfile -t taskfiber/app:local .` builds (image 505 MB), including the vendor check;
- the container starts with `PAYMENTS_DRIVER=fake`, the engine starts, and `/`, `/work`, `/requester`, `/admin` and
  `/api/samples` answer 200 with the cross-origin isolation headers.

The target is vps229, a host shared with other projects:
- TaskFiber runs as its own Compose project, `taskfiber`, in `/opt/taskfiber`.
- It publishes no public port. Cloudflare Tunnel carries HTTPS and WSS.
- It never touches the other projects' containers, nginx (80/443), volumes or networks.

## What runs

| Service | Image | Reachable from |
| --- | --- | --- |
| `fnn` | `ckbolt/fnn:v0.10.1`, already on vps229 (fnn's release binary). Its own keys and volume. | The WebSocket (P2P port 8228) through the tunnel's node hostname. RPC 8227 on the Docker network, and on `127.0.0.1:18327` for the operator over SSH. |
| `app` | `taskfiber/app:local`, built from `deploy/Dockerfile` | The app hostname through the tunnel. `127.0.0.1:13200` for the operator. |
| `cloudflared` | `cloudflare/cloudflared:2026.8.2` (pinned by digest, same as CKBolt's) | Outbound only |

Resources, set by `mem_limit` in compose.yaml:
- about 1.8 GB of RAM at most;
- 2–3 GB of disk, for the images and the fnn store.

vps229 had 15 GB of disk and about 4 GB of RAM free on 2026-11-30.

## Steps

1. **Hostnames (by hand).** Create a Cloudflare Tunnel with two public hostnames:
   - `taskfiber.<domain>` → `http://app:3200`;
   - `taskfiber-node.<domain>` → `http://fnn:8228`.

   Put the tunnel token in `deploy/.env` as `CLOUDFLARE_TUNNEL_TOKEN`.

2. **Copy the repository.**

   ```sh
   rsync -a --exclude node_modules --exclude .next --exclude data/*.db* --exclude spikes/_nodes ./ vps229:/opt/taskfiber/
   ```

3. **Secrets, on the server only.** Create `deploy/.env` with:
   - `FNN_KEY_PASSWORD`: long and random;
   - `CLOUDFLARE_TUNNEL_TOKEN`.

   Create `deploy/app.env` from `deploy/app.env.example`, and in it:
   - generate a new testnet-only grant wallet:
     `node -e "console.log('0x'+require('crypto').randomBytes(32).toString('hex'))"`, then put the key in
     `GRANT_WALLET_PRIVATE_KEY`;
   - set `ADMIN_TOKEN` to something long and random.

4. **Start the node, then fund it and the grant wallet.**
   - Run `docker compose -f deploy/compose.yaml up -d fnn`.
   - Read the node's CKB address with `fnn-cli` or `node_info` over the SSH tunnel, and the grant wallet's address in
     the admin view after step 6.
   - Claim testnet CKB for both from https://faucet.nervos.org (or the faucet API, as in `spikes/wallet.mjs`):
     - the platform node: about 20,000 CKB, enough for 40 worker channels of 500 CKB;
     - the grant wallet: 50,000 CKB or more.

5. **The node's peer id.**
   - Run `docker compose -f deploy/compose.yaml logs fnn | grep -o 'PeerId([^)]*)'`.
   - Put it in `PLATFORM_DIAL_ADDRS` in `deploy/app.env`: `/dns4/taskfiber-node.<domain>/tcp/443/wss/p2p/<peer id>`.

6. **Start everything.** Run `docker compose -f deploy/compose.yaml up -d --build`. Then:
   - `https://taskfiber.<domain>/api/platform` answers the node id;
   - `/work` starts a browser node that shows "Node online".

7. **Seed the demo.** The seed needs an fnn node to play the demo requester, with a channel to the platform. On the
   server, the platform node itself cannot be that requester. Two options:
   - Run the seed locally against the hosted app, with the spike requester node connected to the hosted platform node.
   - Simpler: create the demo projects from the UI with a browser node ("Fund from my Fiber node"), then run the
     simulator from the operator's machine.

   This step is to be settled on the first deploy.

8. **Check.**
   - Run `scripts/e2e/browser-worker-flow.mjs https://taskfiber.<domain>` and
     `scripts/e2e/browser-requester-flow.mjs https://taskfiber.<domain>` from the operator's machine. Their test-only
     gold lookup reads a local database, so on a hosted run the worker flow uses an operator-only endpoint (to add) or
     is done by hand.
   - Watch `/admin`.

## Operations

| Task | Command |
| --- | --- |
| Logs | `docker compose -f deploy/compose.yaml logs -f app` (JSON lines) |
| Back up the database | `docker compose -f deploy/compose.yaml exec app node -e "require('better-sqlite3')('/data/taskfiber.db').backup('/data/backup.db')"`, then copy it out |
| Back up the node | Stop `fnn`, then copy the `taskfiber_fnn` volume. It holds the channel states: never restore an old copy over a newer one. |
| Update | Pull the repository, then `docker compose -f deploy/compose.yaml up -d --build app` |
| Stop everything | `docker compose -f deploy/compose.yaml down` (volumes stay) |
