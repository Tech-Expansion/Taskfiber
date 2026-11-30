# Prep-week spikes (30 Nov 2026)

**This folder is experiment code from the prep week, not product code.** The product is written from 4 Dec in its own
folders. Nothing here is imported by the product.

## Setup

Every spike ran on **CKB testnet** with **fnn v0.10.1**, the latest stable release (2026-11-13). The binary was the
official `fnn_v0.10.1-x86_64-windows.tar.gz`, with SHA-256 `d4830db4…5241ac`, which matches the release digest. Three
nodes ran natively on one Windows machine. Their P2P ports were bound to 127.0.0.1 and they announced no address. They
reached the public bootnodes and the public CKB RPC (`https://testnet.ckbapp.dev/`).

| Node | Role | RPC | Channels |
| --- | --- | --- | --- |
| `platform` | TaskFiber's own node | 127.0.0.1:8327 | opened platform → worker, 1,000 CKB, private |
| `worker` | a new worker who holds only a small "reserve grant" | 127.0.0.1:8337 | accepted from the platform |
| `requester` | a requester who funds a project | 127.0.0.1:8347 | opened requester → platform, 1,000 CKB, private |

Funding came from a spike wallet that claimed 100,000 testnet CKB from faucet-api.nervos.org, with no login. The
wallet then sent exact amounts to each node: platform 3,000, requester 1,500, worker 101 and later another 70. Keys,
passwords and node state live in `_nodes/` and binaries in `_bin/`; git ignores both.

```
node setup-nodes.mjs                                 # keys + configs (idempotent)
powershell -File nodes.ps1 start|stop|status [node]  # run the nodes
node wallet.mjs info | claim 100000 | send <node> <ckb>
node s1-channel-payment/run.mjs; node s2-hold-invoice/run.mjs; node s4-funding-models/run.mjs
node s5-throughput/run.mjs 50 1 1;  node s3-worker-onboarding/offline-worker.mjs recover
```

RPC method names and parameters come from the v0.10.1 RPC README (`crates/fiber-lib/src/rpc/README.md` at tag
`v0.10.1`), cross-checked against `ckbolt-hub/docs/research/fiber-node.md`. Where the README and the node disagreed,
the node's behaviour is recorded below.

## Results in one table

| Spike | Result | Key numbers |
| --- | --- | --- |
| [S1](s1-channel-payment/README.md) two nodes, channel, payment | **Works** | Open → ChannelReady in 87 s (requester channel: 53 s). First payment 135 ms, fee 0. **A new worker needs ≈162 CKB on-chain to accept a channel**: with 101 CKB the channel was aborted |
| [S2](s2-hold-invoice/README.md) hold invoice | **Works** both ways | Held 60 s, then settled (payer Success, preimage matches) or cancelled (payer Failed, `InvoiceCancelled`); ≈0.2 s per step. The payer picked a TLC expiry 5.8 and 9.8 days out; `final_expiry_delta` < 160 min is refused |
| [S3](s3-worker-onboarding/README.md) worker onboarding | **Recommend a browser Fiber node + reserve grant + a platform-opened channel** | Worker offline: the payout fails at once (40 ms, nothing locked). Back online: paid again within 5 s. Fiberfly (same owner) runs this pattern on testnet: 21 player channels, ≥100 successful payouts |
| [S4](s4-funding-models/README.md) requester funding | **Recommend (a) fund once, platform escrow** | Fund 300 CKB in 150 ms, refund 50 CKB in 137 ms. (b) works only with a trampoline-enabled invoice plus a hop hint: 241 ms, 0.1 % routing fee |
| [S5](s5-throughput/README.md) 50 sequential payments | **No bottleneck** | 50/50 succeeded; p50 137 ms, p99 153 ms, 7.2/s. Also 100/100 at concurrency 10 (73/s) |

## Facts for the product (each one changes code or docs)

1. **Reserve grant size.** A node that auto-accepts a CKB channel adds its `auto_accept_channel_ckb_funding_amount`:
   100 CKB by default in v0.10.1. fnn's funding transaction must also leave a change cell of at least 61 CKB. So a
   new worker needs about 100 + 61 + fee ≈ **162 CKB**. With 101 CKB, fnn logged "can not create change cell, left
   capacity=0.99999863" and the channel ended `Closed / FUNDING_ABORTED`. A later top-up did not revive it: it had to
   be reopened. Fiberfly's grant constants measured the same rule independently.
2. **Always set `tlc_expiry_limit` on payouts.** Without it the payer adds a random `k × 4 h` to the TLC expiry, up
   to 14 days; we saw 5.8 and 9.8 days. fnn refuses a limit below `final_expiry_delta + 4 h` ("too small for random
   expiry reserve 14400000"), so the floor is about **400 min**. We use 420 min. This bounds how long a stuck payout
   can lock platform liquidity.
3. **Offline receivers fail fast.** A payout to an offline node fails at route-finding ("no path found") before
   any TLC is sent, so payouts can simply be queued and retried. An invoice made before the worker went offline was
   paid normally once it came back.
4. **Private last hop.** Paying a node behind a private channel through the platform needs `hop_hints`. fnn refuses
   hints unless the invoice was created with `allow_trampoline_routing: true` ("invoice does not support hop hints").
5. **Docs vs node.** The README says the minimum `final_expiry_delta` is "16 hours"; the node enforces
   9,600,000 ms (160 min). It says `cancel_invoice` works only on `Open`; it worked on a `Received` (held) invoice.
6. **Channel reserve.** After a 1,000 CKB open, the opener's local balance was 900 (100 CKB reserve) and the
   acceptor's was 0 (its 100 CKB contribution is its reserve). Inbound capacity for the worker therefore equals the
   platform's funding minus 100 CKB.

## Not tested here (tested later, in the product)

- A worker that goes offline *after* a TLC was sent but before it settled. The platform's liquidity then stays locked
  until the TLC expires (≥ 400 min), or a force close happens.
- Payout over a real fiber-js browser node on an https page. CKBolt (fiber-js 0.10.1) and Fiberfly (0.9.x) already do
  this on testnet. TaskFiber will verify it again in the build.
- Node restarts during a payout, and channel force close.
