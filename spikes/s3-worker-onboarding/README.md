# S3: how a new worker with no channel gets paid

**Recommendation: (b) a browser Fiber node for each worker.** The platform sends a one-time reserve grant and opens
an inbound channel to that node while the worker takes the qualification test. Payouts are queued while the worker is
offline. The code comes from CKBolt and Fiberfly: same owner (TEX Labs), vendored with attribution, with the organiser's
permission (docs/ARCHITECTURE.md, "Reuse from CKBolt").

## Options compared

Measured on 2026-11-30 where marked [M]; [E] means evidence from TEX Labs' running products; the rest is from docs.

| | (a) Worker runs own fnn | (b) Browser Fiber node (fiber-js 0.10.1) | (c) Channel-less receive / Claim Cell / hosted LSP | (d) Custodial sub-balance on the platform |
| --- | --- | --- | --- | --- |
| Available today | Yes (fnn binary or Fiber Studio desktop) | Yes. CKBolt runs fiber-js 0.10.1 on testnet [E]; Fiberfly pays players' browser nodes [E] | **No** with our own fnn v0.10.1: the JIT LSP is an unmerged PR (#1766) usable only via Fiber Studio 1.1.6; Claim Cell is a DAO proposal with no audit; the hosted LSP is in v0.11.0-rc1, "not for mainnet", and payers need v0.11 | Yes |
| What the worker does | Install a node, fund ≈ 500 CKB, open a channel, keep it online | Open the web app. A node starts in the tab: 4.7 s first start, 1.5 s on reload (CKBolt research) | — | Nothing until withdrawal |
| On-chain CKB the worker needs | Its own channel funding | **≈ 162 CKB**, sent by the platform as a grant [M, S1]. It stays the worker's and returns on channel close | — | None |
| Platform liquidity per worker | Inbound from the worker's channel | The platform funds the channel. A 1,000 CKB channel gives 900 inbound for the worker [M] | — | None per worker |
| Time to first payout | Hours to days | Grant tx plus channel open: S1 took 87 s open → ready [M]. This runs during the ~5 min qualification test | — | Instant (ledger) |
| Payout when the worker is offline | Node usually online | Fails at once ("no path found", 40 ms, nothing locked); queue it. **Back online → paid within 5 s** [M] | Buffered (the point of these designs) | Ledger credit |
| Per-batch payment is a real Fiber payment | Yes | **Yes**: the worker's node makes an invoice for each batch, and the preimage is the receipt | — | **No**: only the withdrawal is |
| Custody of earnings | Worker | **Worker** (keys in the browser) | Partly the LSP | **Platform** |
| UX | Poor for a mass audience | Good on desktop Chrome/Edge and Chrome Android. Firefox and iOS Safari are unverified | — | Best |
| Effort for us | Low (paste a pubkey; CKBolt has "own node" checks) | **Low to medium**: browser node, inbound channels, withdraw (CKBolt) and grants (Fiberfly) already exist | High, and blocked upstream | Low |
| Fits the judging (relevance to Fiber, real vs mocked) | Yes | **Best** | — | Weak: Fiber only at cash-out |

## Measurements [M]

- Offline worker: `send_payment` to a stopped worker failed in **40 ms** with "Failed to build route, PathFind error:
  no path found". No TLC was sent.
- After restarting the worker: the first payout succeeded **5 s** after the process started (2 failed tries while it
  started). An invoice made before the worker went offline was then paid in 152 ms.
- A payout needs `tlc_expiry_limit` ≥ `final_expiry_delta` + 4 h (fnn's "random expiry reserve"), so at least about
  400 min. We use 420 min. This caps how long a worker who vanishes mid-payment can lock the platform's liquidity.
- Reserve grant: 101 CKB fails and 171 succeeds (S1). The rule is contribution + 61 CKB change + about 1 CKB fees.

## Evidence from running products [E]

- **Fiberfly** (vps229, `fiber-bird-*` containers, fnn v0.9.1, deployed 2026-11-27). The game pays each collected
  item as a Fiber payment to the player's browser node.
  - Read-only RPC on 2026-11-30: **21** ChannelReady channels to players; the last 100 queried payments were all
    `Success`, 0 failed.
  - It sends players "reserve grants" (constants: contribution + 61 CKB change + 1 CKB fee room) and opens inbound
    channels to them.
- **CKBolt** (vps229, fnn v0.10.1; fiber-js 0.10.1 in ckbolt-web). The hub opens inbound channels to visitors'
  browser nodes and pays their invoices (testing-testnet.md, scenario S4 "BTC to CKB into the browser node").

## Custody and risks of (b), to state in the docs

- **Worker funds are not in TaskFiber's custody.** The keys and channel state live in the worker's browser. The
  platform cannot move a worker's balance.
- **Losing the browser data loses the channel state.** Mitigations:
  - derive the node keys from a passphrase or passkey;
  - nudge workers to withdraw;
  - offer "withdraw on threshold".
- **The WASM node has no watchtower.** If the platform published an old channel state while the worker stays offline
  past the commitment delay, the worker could lose funds. The worker trusts the platform not to cheat in that window.
  The platform is the only counterparty. Say so.
- **The tab must be open to receive.** That suits a task app, because workers are online while they work. Payouts
  for an offline worker are queued (the platform still holds the requester's budget until then; see S4).
- **Browser needs:**
  - cross-origin isolation;
  - about 15 MB of WASM;
  - a `wss://` endpoint for the platform node (a TLS proxy; CKBolt and Fiberfly use a Cloudflare tunnel).
  The worker page never needs a wallet popup, because the grant replaces JoyID funding, so strict COOP/COEP is fine
  there. Safari support is unverified.
- **Mainnet cost.** About 162 CKB grant plus channel liquidity (≥ 100 CKB reserve + inbound) per active worker. For
  scale this needs an LSP or JIT channels (roadmap: hosted LSP in fnn 0.11).

## Cash-out

The worker closes the channel cooperatively to their own CKB L1 address. CKBolt's withdraw flow does this, and a CCC
wallet such as JoyID can receive. From there:
- the docs point to Twine (P2P CKB ↔ local currency, testnet beta) and Dular (mobile money, testnet), cited only;
- or to exchanges. No integration is built.
