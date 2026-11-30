# Real vs mocked

A living table, updated whenever something changes. The submission copies its final state. The status of each row is
one of:
- **Real**: works end to end on CKB testnet with real Fiber payments;
- **Simulated**: works, but against a fake or a script;
- **Mocked**: UI only;
- **Planned**: not built.

Last update: 2026-11-30 (prep week). The product is not built yet; only the spikes exist.

| Part | Target for the demo | Status today | Notes |
| --- | --- | --- | --- |
| Platform Fiber node (TaskFiber's own fnn v0.10.1) | Real, testnet | Planned (the spikes ran a local one) | A separate node with its own keys, not CKBolt's `fnn-hub` |
| Channel open, invoice payment between our nodes | Real | **Real in spikes** (S1, S4, S5) | Testnet CKB from the public faucet |
| Hold invoices | Not in the core flow | **Real in spikes** (S2) | Possible later for tranche escrow |
| Requester funds the budget (Fiber invoice) | Real | Planned (pattern proven in S4) | Platform holds the unspent budget: custodial escrow |
| Refund of unspent budget (Fiber payment to the requester) | Real | Planned (pattern proven in S4) | |
| Worker browser Fiber node (fiber-js) | Real | Planned | Reuses CKBolt's browser node code |
| Reserve grant (≈162 CKB testnet) + inbound channel to the worker | Real | Planned (rule measured in S1) | Reuses Fiberfly's grant pattern |
| Per-batch payout to the worker's invoice | Real | Planned (proven node-to-node in S1/S5) | Preimage = receipt; `tlc_expiry_limit` 420 min |
| Worker cash-out (cooperative close to an L1 address) | Real | Planned | CKBolt's withdraw flow |
| Cash-out to local currency (Twine, Dular, exchanges) | Links only | Planned | No integration; testnet tools |
| Verification engine (qualification, hidden gold, trust tiers, audit, consensus) | Real code, unit-tested | Planned | Pure logic |
| Simulated workers (honest, random clicker) | **Simulated** | Planned | Seed script; they are labelled as bots in the UI and docs |
| Datasets (pairwise AI responses, image classes) | Real public data, small subset | Planned | Licences go in THIRD_PARTY.md |
| Accounts / auth | Demo-grade | Planned | To decide in Phase 1 |
| Mainnet | Not in scope | — | Testnet only; no real funds |
