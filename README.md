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

## Run it locally (Windows, macOS or Linux; Node 22)

1. **Install.** `npm install`.
2. **Three fnn v0.10.1 nodes on CKB testnet** (platform, worker, requester). They come from the prep-week spikes:
   - run `node spikes/setup-nodes.mjs`;
   - run `spikes/nodes.ps1 start` (PowerShell; or start `fnn` by hand with each node's `config.yml`);
   - fund them and open channels as in `spikes/s1-…` and `spikes/s4-…`: the requester node needs a channel to the
     platform, the platform a channel to the worker node.

   `spikes/wallet.mjs claim` gets testnet CKB from the faucet.
3. **Configure.** Copy `.env.example` to `.env.local` and set:
   - `PLATFORM_DIAL_ADDRS=/ip4/127.0.0.1/tcp/8328/ws/p2p/<platform peer id>` (the peer id is in the node's log);
   - `GRANT_WALLET_PRIVATE_KEY` (a testnet-only key holding CKB);
   - `ADMIN_TOKEN`;
   - `DATABASE_PATH` outside the repository (for example `../taskfiber-state/taskfiber.db`), so `next dev` does not
     reload on every write.
4. **Start.** `npm run dev`, then open http://localhost:3200.
5. **Demo data.**
   - `npx tsx scripts/seed.ts`: the demo requester and two projects, funded over Fiber;
   - `npx tsx scripts/simulate-workers.ts`: 3 careful bots and 1 random clicker, paid for real.

| Check | Command |
| --- | --- |
| Unit and service tests | `npm test` |
| Typecheck, vendor check, tests | `npm run check` |
| Integration test on testnet (moves testnet CKB) | `npm run test:testnet` |
| Real-browser end-to-end runs (system Chrome) | `node scripts/e2e/browser-worker-flow.mjs`, `node scripts/e2e/browser-requester-flow.mjs`, `node scripts/e2e/full-demo.mjs` |
| The requester API from code, with webhooks (no browser; app started with `WEBHOOKS_ALLOW_PRIVATE=1`) | `node scripts/e2e/api-requester-flow.mjs` |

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

Secrets live in `.env.local`, `deploy/.env` and `deploy/app.env`, and node keys in `spikes/_nodes/`. Git ignores all of
them.

## Licence

TaskFiber's own code is under the MIT licence (`LICENSE`). The vendored CKBolt files in `vendor/ckbolt/` keep
their own licence, the Business Source License 1.1 (`vendor/ckbolt/LICENSE`, test networks only). Third-party
libraries, fonts and images: docs/THIRD_PARTY.md.
