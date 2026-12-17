# Real vs mocked

State at submission.

| Status | Meaning |
| --- | --- |
| **Real** | Works end to end on CKB testnet with real Fiber payments, and was run and checked as written |
| **Simulated** | Works, but against a fake or a script |
| **Mocked** | UI only |
| **Planned** | Not built yet |

Last update: 2026-12-17. The product is deployed at https://taskfiber.texlabs.org (vps229, CKB testnet), and
the requester and worker flows passed there in a real browser (docs/TEST_REPORT.md, "Hosted runs"). Locally it runs
against three fnn nodes that `node scripts/local-nodes.mjs up` sets up on CKB testnet (README, "Run it locally").

| Part | Status | Evidence and notes |
| --- | --- | --- |
| Platform Fiber node (fnn v0.10.1, its own keys) | **Real** | On vps229, its own container and keys, funded from the testnet faucet; browser nodes reach it over WSS through Cloudflare Tunnel. Locally, the spike `platform` node. |
| Hosted deployment | **Real** | Docker Compose on vps229 behind Cloudflare Tunnel. Hosted runs: requester funded from a browser node and refunded; worker paid 1.8 s after submit. |
| Requester funds the budget: platform invoice paid over Fiber | **Real** | Testnet integration test: 3.4496 CKB settled in 261 ms. Seed: 60.368 CKB paid by the requester's fnn node. |
| Per-batch payout to an invoice from the worker's own node | **Real** | Integration test: 2 CKB paid 1.27 s after submit. Simulator: three 10 CKB payouts. Every payout has its payment hash and preimage. |
| Results released only after payment | **Real** | `releasedResults` lists an item only when every label behind it is paid. Unit and integration tests cover it. |
| Refund of unspent budget over Fiber | **Real** | Integration test: 1.2096 CKB refunded to the requester's node. |
| Worker's browser Fiber node (fiber-js 0.10.1, vendored CKBolt library) | **Real** | Headless Chrome: the node starts, dials the platform over WebSocket, is online in 9 s and registers. |
| Reserve grant to a browser node and the platform-opened channel (accepted by the browser node) | **Real** | Four real-browser runs on testnet: grant confirmed in 25–60 s, channel ready 70–117 s after the qualification. |
| Requester funding from the browser node (grant, channel, pay) | **Real** | Six real-browser runs: funded in 86–159 s; refunds paid back to the browser node. |
| Top-up from the browser node (its own grant and channel, sized to the top-up) | **Real** | 20 CKB topped up in 61 s on testnet. |
| The node's wallet in "Your Fiber node" (on-chain address, balance, channels with TaskFiber) and "Open channel" from the node's own CKB, no grant | **Real** (local testnet) | `scripts/e2e/own-channel-flow.mjs`, 2026-12-07: 232 testnet CKB sent to the address the page shows, a 150 CKB channel ready 29 s after "Open channel" (Chrome) and 75 s (iPhone profile, WebKit), the project funded over it with no grant, then refunded. An fnn node got the same kind of channel through the API (`accept_channel`, ready in 56 s). Share rules and the 3-channel limit, with requests sent together too, are unit-tested. Not yet on the hosted app. |
| Per-batch payout into a worker's browser node | **Real** | 1.0–1.3 s after submit in three full demo runs (docs/TEST_REPORT.md). |
| Verification engine | **Real** code | Qualification, hidden gold, rolling accuracy, trust tiers, 20% audit, tiebreak, needs-review. 64 unit and service tests. |
| Simulated workers (3 careful, 1 random clicker) | **Simulated** | `scripts/simulate-workers.ts`. Bots are accounts named "bot · …" with `is_bot`. Their behaviour is scripted; their payouts are **real** Fiber payments to an fnn node (locally the worker node of scripts/local-nodes.mjs; on the server `demo-fnn`, which also plays the seeded "Demo Lab" requester's node). |
| Pairwise dataset | Real data, written for the demo | 42 gold and 70 real items, written for the demo, no third-party text. Gold answers stay on the server. |
| Reviews dataset (text classification) | Real data, written for the demo | 100 short product reviews (40 gold, 60 real), written for the demo, no third-party text. |
| "Model" suggestions on the reviews sample | **Simulated** | The sample's suggestions are a stand-in for a requester's model, written by hand: right on 52 of the 60 real items. The suggestion feature itself is real: any requester can send their own model's guesses (form, file or API). Check items get the server's guesses, wrong on half of them, so a worker who accepts every guess fails the qualification (unit-tested). |
| Requester API (API keys as Bearer) | **Real** | `scripts/e2e/api-requester-flow.mjs` on local testnet: a key created a text project, registered an fnn v0.10.1 node, funded it from that node, downloaded results and closed it; the refund was paid into the same node. Keys cannot manage keys or the webhook, cannot swap the registered node for another, and an invoice a key attaches must name its payee; a revoked key and another account's key are refused (tested). On the hosted app (`api-hosted-check.mjs`, no money moved): keys, refusals, a text project created by a key, the funding invoice, a key refused when it tries to swap the node. An fnn node outside TaskFiber's network, reaching it only over the public WebSocket address, is **not tested**. |
| Webhooks (signed, retried) | **Real** | The same run received 8 events (test, funded, results released ×3, refund requested, refund paid, closed), every signature valid. Retries, the cursor, the address guard (IPv4 and IPv6, IPv4-in-IPv6 decoded), the 5-second deadline against an endpoint that drips its answer, the per-account share of each pass and the one-time secret are unit-tested; on the hosted app a name that resolves to 10.0.0.1 was saved but never contacted. Private addresses are refused at connection time; local tests lift that with `WEBHOOKS_ALLOW_PRIVATE=1`. |
| Projects paid in RUSD | **Real** | On the hosted app: an RUSD project funded over Fiber, and a worker's browser node paid 0.3 RUSD 2.8 s after submit (docs/TEST_REPORT.md). A requester's own browser node opening an RUSD channel is not tested yet. |
| AI agents as workers (API key, own fnn node) | **Real** | On the hosted app: gemma3:4b qualified 10/10 and was paid 4 CKB for a batch 3.1 s after submit (docs/TEST_REPORT.md). Its node reached the platform node through an SSH tunnel, as no public TCP address is open yet. |
| Image dataset | Real public data | Oxford-IIIT Pet (CC BY-SA 4.0) and Caltech-101 (CC BY 4.0), 150 resized images. |
| Accounts | Demo-grade | A display name and an httpOnly session cookie. No email, password or recovery: a testnet demo choice. The judges' shared demo requester (`/api/demo/login`) is read-only. |
| Worker cash-out to an L1 address | **Real** | In a real browser on testnet, the worker's share (reserve plus earnings, 109.99999472 CKB after the fee) reached the address it typed. `shutdown_channel` with a `close_script`. Refill grants for a new channel afterwards are unit-tested. |
| Cash-out to local currency (Twine, Dular, exchanges) | Links only | No integration. |
| Hold invoices | Real in spike S2 only | Not used in the product flow. |
| Mainnet | Not in scope | Testnet only. No real funds. |
| Landing page hero (a knot of glowing fibers with pulses running along them) | **Illustration** | An animation, not live data: the pulses stand for payments but are not tied to real ones. The live numbers are in the page's "Live" section, read from the database. |
| Project details (summary, category, tags, organisation, website, guidelines link, contact, languages) | **Real, informational** | Stored and shown to workers. Languages are shown, not checked: TaskFiber has no worker profiles. |
| Project rules (pass mark, minimum accuracy, time per batch, batches per worker, close date, sensitive-content consent, unlisted) | **Real, enforced** | The server applies each one (unit-tested); a project past its close date is closed and refunded by the engine. |
| 3D background | Decoration | TaskFiber's own WebGL scene after the design template's look (docs/THIRD_PARTY.md); nothing third-party is loaded. |
