# Real vs mocked

A living table, updated whenever something changes. The submission copies its final state.

| Status | Meaning |
| --- | --- |
| **Real** | Works end to end on CKB testnet with real Fiber payments, and was run and checked as written |
| **Simulated** | Works, but against a fake or a script |
| **Mocked** | UI only |
| **Planned** | Not built yet |

Last update: 2026-11-30, evening. The product runs locally against the spike fnn nodes on CKB testnet. It is not
deployed yet.

| Part | Status | Evidence and notes |
| --- | --- | --- |
| Platform Fiber node (fnn v0.10.1, its own keys) | **Real** | Locally, the spike `platform` node. On vps229, its own container. |
| Requester funds the budget: platform invoice paid over Fiber | **Real** | Testnet integration test: 3.4496 CKB settled in 261 ms. Seed: 60.368 CKB paid by the requester's fnn node. |
| Per-batch payout to an invoice from the worker's own node | **Real** | Integration test: 2 CKB paid 1.27 s after submit. Simulator: three 10 CKB payouts. Every payout has its payment hash and preimage. |
| Results released only after payment | **Real** | `releasedResults` lists an item only when every label behind it is paid. Unit and integration tests cover it. |
| Refund of unspent budget over Fiber | **Real** | Integration test: 1.2096 CKB refunded to the requester's node. |
| Worker's browser Fiber node (fiber-js 0.10.1, vendored CKBolt library) | **Real** | Headless Chrome: the node starts, dials the platform over WebSocket, is online in 9 s and registers. |
| Reserve grant to a browser node and the platform-opened channel (accepted by the browser node) | **Real** (code path) | Unit-tested on fakes. Testnet run in a real browser: see docs/PROGRESS.md. |
| Requester funding from the browser node (grant, channel, pay) | **Real** (code path) | The same grant and channel path as workers. Testnet browser run pending. |
| Verification engine | **Real** code | Qualification, hidden gold, rolling accuracy, trust tiers, 20% audit, tiebreak, needs-review. 62 unit and service tests. |
| Simulated workers (3 careful, 1 random clicker) | **Simulated** | `scripts/simulate-workers.ts`. Bots are accounts named "bot · …" with `is_bot`. Their behaviour is scripted; their payouts are **real** Fiber payments to the spike worker node. |
| Pairwise dataset | Real data, written for the demo | 42 gold and 70 real items, written for the demo, no third-party text. Gold answers stay on the server. |
| Image dataset | Real public data | Oxford-IIIT Pet (CC BY-SA 4.0) and Caltech-101 (CC BY 4.0), 150 resized images. |
| Accounts | Demo-grade | A display name and an httpOnly session cookie. No email, password or recovery: a testnet demo choice. |
| Worker cash-out to an L1 address | Planned | The vendored CKBolt withdraw code is in place. No UI yet. |
| Cash-out to local currency (Twine, Dular, exchanges) | Links only | No integration. |
| Hold invoices | Real in spike S2 only | Not used in the product flow. |
| Mainnet | Not in scope | Testnet only. No real funds. |
