# TaskFiber

A microtask marketplace that pays each worker over [Fiber](https://github.com/nervosnetwork/fiber) (CKB's payment
channel network) as soon as a batch of their work passes automated quality checks. The requester sees a result only
after the worker behind it has been paid.

It is a hackathon entry for "Show Me the Use Case: Fiber Network Product Hackathon", by TEX Labs. **CKB testnet only.**

- **Workers** label AI data (pairwise response rating, image classification, text classification) in the browser,
  or confirm and correct the requester's model's guesses. Their Fiber node runs in the tab. A batch is 18 items plus 2 hidden check items. When it passes, it is paid within seconds, with a payment hash
  and a preimage as the receipt.
- **Requesters** fund a project once over Fiber, watch it fill up, and download only results that have been paid for.
  They close the project to get the unspent budget refunded over Fiber. From the pages, or from code: API keys,
  webhooks and their own fnn node ([docs/API.md](docs/API.md), `/developers`).
- **CKB or RUSD.** A project is priced and paid in CKB or in RUSD, a dollar stablecoin on CKB testnet, each over its
  own Fiber channels.
- **Rules, not reviewers.** Qualification (8/10), hidden gold items, rolling accuracy ≥ 80%, trust tiers, a 20% audit,
  trust-weighted tiebreaks, needs-review. docs/PRD.md has the details.

| Read | For |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | Product, users, the verification algorithm, business model |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, data model, payment sequences, state machines, custody |
| [docs/API.md](docs/API.md) | The requester API: keys, endpoints, webhooks, funding and refunds from your own fnn node |
| [docs/TEST_REPORT.md](docs/TEST_REPORT.md) | What ran on testnet and how it went |
| [docs/REAL_VS_MOCKED.md](docs/REAL_VS_MOCKED.md) | What is real and what is simulated |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Deploying on a VPS with Docker Compose and Cloudflare Tunnel |
| [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md) | Libraries, vendored CKBolt code, datasets, services |
| [docs/PRIOR_ART.md](docs/PRIOR_ART.md) | Similar projects |
| [docs/LESSONS.md](docs/LESSONS.md) | Mistakes made while building it, and the rules they led to |

## Run it locally

You need Node 22 or later, git, and an internet connection: the setup downloads fnn from GitHub, claims testnet CKB
from the public faucet, and the nodes join CKB testnet. Checked from a fresh clone on Windows 11 and on Ubuntu 24.04
(WSL) on 6 Dec 2026. The script also knows the macOS builds of fnn, but macOS was not tried.

```sh
git clone https://github.com/Tech-Expansion/Taskfiber.git taskfiber
cd taskfiber
npm install
node scripts/local-nodes.mjs up    # 3 to 6 minutes the first time
npm run dev                        # http://localhost:3200
```

`node scripts/local-nodes.mjs up` sets up the Fiber side, on CKB testnet only:

- downloads fnn v0.10.1 for your system from the Fiber releases on GitHub and checks its SHA-256;
- makes three nodes (the platform's, a requester's, a worker's) and a wallet in `../taskfiber-local`, next to the
  clone, and starts them;
- claims 100,000 testnet CKB from the faucet and sends each node its share;
- opens two channels: requester → platform and platform → worker;
- writes `.env.local`, unless you already have one.

Run it again and it skips what is done. Then, in a second terminal:

```sh
npm run seed       # a demo requester with three projects, funded over Fiber
npm run simulate   # four bots label a batch each: the three careful ones are paid, the random clicker is caught
```

What to try:

- **Work.** Open http://localhost:3200/work and start your Fiber node; it runs in the tab, behind a password you
  choose. Pass a project's qualification (8 of 10). TaskFiber then sends your node a small testnet CKB grant and opens
  a channel to it, which takes 1–3 minutes once. Label a batch: when it passes its checks, the payment arrives within
  seconds. A channel unused for 3 days is closed, and what it holds for you goes to your node's address; coming back
  opens a new one.
- **Request.** http://localhost:3200/api/demo/login opens the demo requester's projects (shared, so read-only). To
  make your own project, exit the demo and choose Request.
- **Operator view.** http://localhost:3200/admin, with `ADMIN_TOKEN` from `.env.local`.

To stop, press Ctrl+C in the `npm run dev` terminal, then run `node scripts/local-nodes.mjs stop`. To start again, run
`node scripts/local-nodes.mjs start`, then `npm run dev`. `node scripts/local-nodes.mjs status` shows the nodes, their
balances and their channels.

### Configuration

`up` writes a `.env.local` like this one:

```sh
DATABASE_PATH=/home/you/taskfiber-local/taskfiber.db   # outside the clone, so next dev does not reload on writes
PAYMENTS_DRIVER=fiber
FIBER_RPC_URL=http://127.0.0.1:8327                     # the platform node's RPC
PLATFORM_DIAL_ADDRS=/ip4/127.0.0.1/tcp/8328/ws/p2p/Qm…  # where browser nodes reach the platform node
CKB_RPC_URL=https://testnet.ckbapp.dev/
GRANT_WALLET_PRIVATE_KEY=0x…                            # the setup's testnet wallet, which sends the grants
ADMIN_TOKEN=…
DEMO_LOGIN=true
```

`.env.example` lists every setting, including grant and channel sizes and the payout expiry. To run it on a server,
see docs/DEPLOY.md.

### Known limitations

- CKB testnet only. The faucet gives one address at most 300,000 testnet CKB a month.
- RUSD needs RUSD on the platform node (for workers' channels) and on the requester's node, which opens its own RUSD
  channel to fund a project: get it from the Stable++ testnet faucet. Cash out closes CKB channels only.
- A worker's Fiber node runs in the browser tab: closing or reloading the tab stops it, and payouts wait until it is
  back. It needs Chrome or Edge, Firefox 145+, or Safari 16.4+.
- Locally, the browser node reaches the platform node at 127.0.0.1, so open the site on the computer that runs it,
  not from a phone on your network. The hosted app has no such limit.
- A new node's first channel takes 1–3 minutes, while CKB testnet confirms it.
- Ports 3200 and 8327–8348 must be free.
- What is real and what is simulated: docs/REAL_VS_MOCKED.md.

## Checks

| Check | Command |
| --- | --- |
| Unit and service tests | `npm test` |
| Typecheck, vendor check, tests | `npm run check` |
| Integration test on testnet, with the local nodes running (moves testnet CKB) | `npm run test:testnet` |
| Real-browser end-to-end runs (system Chrome) | `node scripts/e2e/browser-worker-flow.mjs`, `node scripts/e2e/browser-requester-flow.mjs`, `node scripts/e2e/full-demo.mjs` |
| A channel from the browser node's own CKB ("Open channel"), then funding over it with no grant | `node scripts/e2e/own-channel-flow.mjs` (sends the node testnet CKB from the local grant wallet with `scripts/e2e/send-ckb.ts`) |
| The requester API from code, with webhooks (no browser; app started with `WEBHOOKS_ALLOW_PRIVATE=1`) | `node scripts/e2e/api-requester-flow.mjs` |
| An AI model as the worker: it picks projects, qualifies, labels and is paid (a free local model in [Ollama](https://ollama.com): `ollama pull gemma3:4b`) | Through the site: `node scripts/e2e/ai-worker.mjs --model gemma3:4b`; API only, with an API key and its own fnn node as its wallet (funded from the faucet, 162 CKB; channel set up through the API, docs/API.md "Workers and AI agents"): `node scripts/e2e/ai-worker-api.mjs --model gemma3:4b [--key tfk_…] [--dial <TCP address of the platform node>]` |

## How it is built

- One Next.js 16 app: pages, `/api` route handlers, and an engine loop started from `instrumentation.ts`. It uses
  SQLite (better-sqlite3).
- Payments go through a `PaymentsPort`: `FiberPayments` talks to the platform's fnn node over JSON-RPC; `FakePayments`
  is for tests.
- The browser Fiber node (fiber-js 0.10.1) and the fnn RPC client are TEX Labs' own CKBolt code, vendored byte for
  byte in `vendor/ckbolt/` with the organiser's permission (docs/ARCHITECTURE.md). Everything else was written for
  TaskFiber, starting 30 Nov 2026.
- The UI follows the team's "modern-landing-page" template. The 3D background and the hero's fiber knot are
  TaskFiber's own WebGL code, after the template's look (docs/THIRD_PARTY.md).

Secrets live in `.env.local`, `deploy/.env` and `deploy/app.env`, which git ignores. The local setup keeps node keys
and its wallet in `../taskfiber-local`, outside the clone.

`spikes/` holds the prep-week experiments that measured Fiber's behaviour before the build (spikes/README.md). The
product does not use them.

## Licence

TaskFiber's own code is under the MIT licence (`LICENSE`). The vendored CKBolt files in `vendor/ckbolt/` keep
their own licence, the Business Source License 1.1 (`vendor/ckbolt/LICENSE`, test networks only). Third-party
libraries, fonts and images: docs/THIRD_PARTY.md.
