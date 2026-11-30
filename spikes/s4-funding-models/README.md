# S4: how the requester funds a project

**Recommendation for the MVP: (a) fund once.** The requester pays one platform invoice for the whole budget. The
platform pays workers from that project's escrow by published rules, and refunds the unspent part by paying a
requester invoice. Run on 2026-11-30 on three testnet nodes; output in `result.json` and `run.log`.

## Measured

| Step | Result |
| --- | --- |
| requester → platform private channel, 1,000 CKB | ChannelReady in **53 s** |
| (a) Fund: platform `new_invoice` 300 CKB, requester pays | **150 ms**, fee 0 (direct channel) |
| (a) Refund: requester `new_invoice` 50 CKB, platform pays | **137 ms**, fee 0 |
| (b) Requester pays a worker invoice of 5 CKB through the platform, plain invoice + `hop_hints` | **Refused**: "invoice does not support hop hints" (first run) |
| (b) Same, invoice made with `allow_trampoline_routing: true` + `hop_hints` | **Success, 241 ms**, fee 0.005 CKB: the platform's 0.1 % forwarding fee |
| (b) Without a hop hint (plain or trampoline invoice) | "Failed to build route, PathFind error: no path found": the last hop is a private channel |

## Comparison

| | (a) Fund once, platform escrow | (b) Requester's node pays each worker, routed via the platform | (c) Per-tranche hold invoices (a variant of a) |
| --- | --- | --- | --- |
| Requester online | Once, to fund (and to receive the refund) | **At every batch payout**: their node must send it | Once, to pay N holds |
| Matches "fund the budget once" | **Yes** | No | Yes |
| "Pay first, release after" control | The platform pays by rule, then releases results | The requester's node must pay before release, so payout depends on requester uptime | The platform settles a tranche when it pays a batch |
| Custody | **The platform holds the unspent budget** (custodial escrow) | None | The budget sits as held TLCs. The platform can settle any time (it made the hashes); unsettled holds are refunded by cancel or expiry |
| Platform fee | Added to the invoice (12 % default) | Must be the routing fee, and the requester must raise `max_fee_rate` (default 0.5 %) | As (a) |
| Limits | Channel liquidity requester → platform | Needs trampoline invoices + hop hints for every worker | Holds last at most days (S2), use 1 of 125 TLC slots each, and lock liquidity until settled |
| Effort | Low | Medium | Medium |

## Why (a)

- It matches the product: the requester funds once and leaves.
- The platform can apply the published payout rules, with no requester discretion and no requester uptime needed.
- It also keeps the 12 % fee and the refund simple.

The cost is custody of the unspent budget. We state it in REAL_VS_MOCKED and the README.

Mitigations:
- a per-project ledger shown to the requester;
- refund on demand, and automatically at project end;
- a testnet-only cap.

## Later

(c) per-tranche holds would make refunds automatic for short projects. Atomic multi-hop payout (b) is the
non-custodial design once requesters run always-on nodes or an LSP.

The requester can pay the funding invoice from:
- the same browser Fiber node component (funded with CKB through JoyID; CKBolt's funding page exists);
- any Fiber wallet, such as Fiber Studio or an fnn node.
