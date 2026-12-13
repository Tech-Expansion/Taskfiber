# TaskFiber architecture

Status: plan of 2026-11-30. The code is the source of truth once it exists; this document is updated with it.

## Components

```mermaid
flowchart LR
  subgraph Browser["Visitor's browser (cross-origin isolated pages)"]
    UI["Next.js pages<br/>worker / requester / admin"]
    BN["Browser Fiber node<br/>fiber-js 0.10.1 WASM<br/>(vendored CKBolt lib)"]
    UI --- BN
  end

  subgraph App["TaskFiber app (one Node.js process)"]
    API["Route handlers /api/*"]
    DOM["Domain: QC, finalization,<br/>assignment, budget (pure TS)"]
    ENG["Engine loop<br/>funding · grants · channels ·<br/>payouts · refunds · expiry"]
    DB[("SQLite<br/>better-sqlite3")]
    PAY["PaymentsPort<br/>FiberPayments | FakePayments"]
    CHN["ChainPort<br/>grant wallet (CCC) · balances"]
    API --> DOM --> DB
    ENG --> DB
    ENG --> PAY
    ENG --> CHN
    API --> PAY
  end

  FNN["Platform fnn v0.10.1<br/>P2P TCP + WebSocket :8228<br/>JSON-RPC private :8227"]
  CKB["CKB testnet<br/>public RPC + indexer"]

  UI -- "HTTPS JSON (same origin)" --> API
  BN -- "WSS P2P: channel, TLCs" --> FNN
  PAY -- "JSON-RPC (private)" --> FNN
  FNN --> CKB
  CHN --> CKB
  BN -- "balances, funding txs" --> CKB
```

- **One app process.** Next.js 16 serves the pages and the `/api/*` route handlers, all on the Node runtime.
  - `instrumentation.ts` starts the engine loop once per process.
  - The engine runs each job in turn every 2 s, so two jobs never act on the same row at once.
- **Platform fnn.** A separate fnn v0.10.1 instance with its own keys, not CKBolt's `fnn-hub`.
  - Locally this is the `platform` node that scripts/local-nodes.mjs runs.
  - On vps229 it will run in its own container, with WSS through Cloudflare.
  - Its P2P port also serves the WebSocket that browser nodes dial (ckbolt-hub deploy/README.md: "fnn's port also
    serves WebSocket for browser Fiber nodes").
- **Browser Fiber node.** The worker's and the requester's own Fiber node, running in the tab.
  - It uses CKBolt's browser node library, vendored byte for byte: keystore, controller, fiber-js adapter, channel
    accept, CKB balance reader, withdraw.
  - It is the only place where a worker's money lives. The platform never holds worker funds.
- **Bring-your-own node.** A worker may register any fnn node instead of a browser node, by giving its node id and P2P
  address. The simulated workers do this with the local `worker` node, so the seed and the tests use real payments.
- **Requester API and webhooks (docs/API.md).** The same route handlers serve scripts: an API key (`tfk_…`) is a
  Bearer token that `accountForToken` resolves like a session. The engine's `webhooks` job turns event-log rows about a
  requester's projects into signed deliveries (`server/services/webhooks.ts`) and posts them in the background, so a
  slow endpoint never holds up payouts. Every webhook connection goes through `server/net/safe-post.ts`, which refuses
  private addresses inside the socket's DNS lookup.

### Why this stack

The brief suggested TypeScript, Next.js, a Node.js API, PostgreSQL or SQLite via Prisma, a job runner, Fiber nodes in
Docker, Vitest and Playwright. We changed these:
- **Next.js route handlers, not a separate API server.** There is one process and one origin, so there is no CORS. The
  browser node pages need COOP and COEP, which a cross-origin API would complicate.
- **SQLite through better-sqlite3 with plain SQL migrations, not Prisma.**
  - It is the persistence CKBolt already runs in production.
  - There is no code generation step and no native query engine.
  - Its synchronous transactions keep the ledger simple.
- **The engine loop runs inside the app process, not a separate job runner.** The scale is small, and every job is
  idempotent and re-reads state from fnn.

## Code layout

```
taskfiber/
  app/                 Next.js App Router: pages and app/api/* route handlers (thin: parse, call server/, answer)
  components/          React UI (worker, requester, admin, node panel)
  lib/                 client-side helpers (format, api client, node session)
  server/
    domain/            pure logic, no I/O: config, qc, finalize, assign, budget, ledger math (unit-tested)
    db/                schema migrations, connection, repositories
    payments/          PaymentsPort + FiberPayments (vendored CKBolt adapter) + FakePayments
    chain/             ChainPort: grant wallet (CCC transfer), on-chain balance (CKB RPC)
    services/          use cases: accounts, projects, qualification, batches, payouts, funding, refunds, node setup
    engine/            the loop and its jobs
    http/              session cookie, admin guard, errors, rate limits
  vendor/ckbolt/       CKBolt code, byte for byte (hub/, web/), SOURCE.md, LICENSE, manifest.json
  scripts/             vendor-ckbolt.mjs, seed.ts, simulate-workers.ts
  data/samples/        demo datasets with their licences
  tests/               vitest: unit/, integration/ (real testnet nodes, opt-in)
  deploy/              Dockerfile, compose, fnn config, runbook
  spikes/              prep-week experiments (not product code)
```

**Module boundary for payments.** Services talk to Fiber only through `PaymentsPort` (server/payments/port.ts):
- `FiberPayments` wraps CKBolt's `FiberRpcAdapter` (vendored `hub/src/infrastructure/fiber/`);
- `FakePayments` is an in-memory implementation for unit tests and UI work without nodes.

`PAYMENTS_DRIVER=fiber|fake` picks one at start.

**Import aliases.**
- `@/…` resolves to `vendor/ckbolt/web/…`, because the vendored web files import each other that way.
- TaskFiber's own code uses `~/…` (the project root) or relative paths.
- The vendored hub files use relative imports.

## Data model

```mermaid
erDiagram
  accounts ||--o{ sessions : has
  accounts ||--o| nodes : "payout/funding node"
  accounts ||--o{ projects : "requests"
  projects ||--o{ items : contains
  projects ||--o{ qualifications : "tests"
  projects ||--o{ batches : "issues"
  accounts ||--o{ worker_projects : "trust per project"
  projects ||--o{ worker_projects : ""
  batches ||--o{ batch_items : ""
  items ||--o{ batch_items : ""
  items ||--o{ labels : ""
  batches ||--o{ labels : ""
  batches ||--o| payouts : "paid by"
  accounts ||--o{ trust_events : ""
  projects ||--o{ fundings : ""
  projects ||--o{ refunds : ""
  projects ||--o{ ledger : ""
  nodes ||--o{ grants : ""
  nodes ||--o{ channel_opens : ""
```

| Table | Key columns | Notes |
| --- | --- | --- |
| `accounts` | id, name, created_at | One account can request and work. |
| `sessions` | token_hash, account_id, expires_at | httpOnly cookie, SHA-256 of a 32-byte token. |
| `nodes` | account_id, node_id, kind (`browser`/`external`), funding_lock (JSON), address, p2p_address | The node that receives payouts and pays funding invoices. |
| `grants` | node_id, amount, tx_hash, status (`sent`/`confirmed`/`failed`) | One per node and purpose. Testnet CKB from the grant wallet. |
| `channel_opens` | node_id, temporary_channel_id, channel_id, platform_amount, peer_amount, status (`requested`/`ready`/`failed`) | The platform's open_channel to the node, accepted by the node. |
| `projects` | id, requester_id, title, task_type (`pairwise`/`image`/`text`), label_set (JSON), instructions, price (shannons), fee_bps, status (`draft`/`funding`/`active`/`paused`/`closed`), settings (JSON) | Thresholds are copied from the config at creation and stay fixed for the project. |
| `items` | id, project_id, payload (JSON), is_gold, gold_answer, suggestion, state (`open`/`final`/`needs_review`), labels_needed, final_label, agreement, confidence, finalized_at | `labels_needed` tells the assigner how many more labels the item wants. `suggestion` is the requester's model's guess (real items) or the server's guess, wrong on half (check items). |
| `qualifications` | account_id, project_id, item_ids, answers, correct, passed, started_at, submitted_at | One attempt per worker and project. |
| `worker_projects` | account_id, project_id, status (`qualifying`/`active`/`blocked`), accuracy, tier | A cache of the rolling window; the source of truth is `trust_events`. |
| `trust_events` | account_id, project_id, kind (`gold`/`audit_miss`), correct, ref, created_at | The rolling window is the last N rows. |
| `batches` | id, project_id, account_id, status (`open`/`submitted`/`passed`/`failed`/`expired`), reserved, issued_at, submitted_at, reason, flags | Uniqueness: one open batch per worker and project. |
| `batch_items` | batch_id, item_id, position, is_gold, slot (`first`/`second`/`audit`/`tiebreak`/`gold`) | The assigner's choice, fixed at issue. |
| `labels` | id, item_id, batch_id, account_id, value, ms_spent, valid, created_at | `valid` is set when the batch passes. Unique (item_id, account_id). |
| `payouts` | id, batch_id, account_id, amount, status (`awaiting_invoice`/`ready`/`sending`/`paid`/`failed`), invoice, payment_hash, preimage, fee, attempts, last_error, paid_at | One per passed batch. |
| `fundings` | id, project_id, amount, invoice, payment_hash, status (`open`/`paid`/`expired`), paid_at | The platform's own invoice. |
| `refunds` | id, project_id, amount, status (as payouts), invoice, payment_hash, preimage | Paid to an invoice from the requester's node. |
| `api_keys` | id, account_id, name, prefix, token_hash, created_at, last_used_at, revoked_at | Only the SHA-256 of a key is stored. At most 5 active per account. |
| `webhooks` | account_id, url, secret, since_event_id | One per account. Events after `since_event_id` are sent. |
| `webhook_deliveries` | id, account_id, dedupe (unique), type, project_id, payload, status (`pending`/`delivered`/`failed`), attempts, next_attempt_at, last_status, last_error | Made from the event log; `dedupe` keeps an event from being queued twice. |
| `webhook_cursor` | last_event_id | How far the event log has been turned into deliveries, so a restart neither re-sends nor skips. |
| `ledger` | id, project_id, kind (`funding`/`reserve`/`release`/`reward`/`fee`/`refund`), amount (signed shannons), ref, created_at | The project escrow. Its balance is the sum of the rows, in one transaction with each state change. |

**Escrow rules.** All amounts are in shannons, as BigInt-safe integers stored as TEXT.
- `available = funded − rewards − fees − refunds − reserved`.
- A batch is issued only when `available` covers its worst case, `items × price × (1 + fee)`. That amount is reserved
  at issue.
- A passed batch turns its reservation into `reward` plus `fee` when the payout succeeds.
- A failed or expired batch releases its reservation.

## Payment flows

All fnn calls are named as in the fnn v0.10.1 RPC reference (`crates/fiber-lib/src/rpc/README.md` at tag v0.10.1,
cited in code comments) and were exercised in spikes S1–S5.

### Node setup (worker or requester)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser node
  participant A as TaskFiber app
  participant F as Platform fnn
  participant C as CKB testnet
  B->>F: connect (WSS /p2p/<platform peer id>)
  B->>A: POST /api/node {nodeId, fundingLock}
  A->>A: address = lock → ckt1… (CCC)
  Note over A: worker: after passing qualification<br/>requester: after creating a project
  A->>C: grant tx: GRANT (≈170 CKB worker,<br/>budget + 170 CKB requester) from grant wallet
  B->>C: read balance until it covers the contribution + 62 CKB
  B->>A: POST /api/node/channel
  A->>F: list_peers (connected?) then open_channel {pubkey, funding_amount, public:false}
  A-->>B: temporary_channel_id
  B->>B: accept_channel {temporary_channel_id, funding_amount = contribution}<br/>(CKBolt hub-accept.ts, retries while not arrived)
  F->>C: funding tx
  A->>F: list_channels until ChannelReady (≈90 s in S1)
```

- **Worker contribution: 100 CKB.** This is the fnn reserve plus 1 CKB. Spike S1 showed that the node also needs a
  change cell of at least 61 CKB, so the worker grant is about 170 CKB.
- **Requester contribution:** the budget plus the reserve, so the node can pay the funding invoice through the channel.
- **The platform puts in `WORKER_CHANNEL_CKB`** (default 500 CKB) so that it can pay the worker.
- **Grants go only to browser nodes** registered from the site's pages (2026-12-12). An fnn node (`kind: "external"`,
  e.g. an AI agent's wallet) funds its own share; a grant asked with an API key gets 403, and a key cannot register a
  browser node. Registered with its funding lock, an fnn node's share is checked on chain before the platform opens.
- **Idle worker channels are closed** (`server/engine/idle-channels.ts`, 2026-12-12): after `WORKER_CHANNEL_IDLE_DAYS`
  (3) with no batch and no payout, and never while a batch is open or a payout is on its way, the engine closes the
  channel so the platform's side comes back: cooperatively when the node is connected, by force when it is not, at
  most 3 a pass, checked every 10 minutes (the CKBolt hub's idle close rules). The worker's balance goes to its own
  address; a worker who comes back gets a new channel from that CKB (the grant is not given again while the node holds
  enough). `channel_opens.closed_at` and `close_reason` record it; events `channel.idle_closed`,
  `channel.idle_close_failed`.
- **RUSD** (`server/domain/assets.ts`, 2026-12-13). A project is priced and paid in CKB or RUSD (`projects.currency`);
  its funding invoice, payouts and refund are in it, and an invoice in another currency is refused. Channels are per
  currency (`channel_opens.currency`). A worker's RUSD channel is opened by the platform with `WORKER_CHANNEL_RUSD`
  (50) and accepted by the worker's node by itself (fnn's RUSD whitelist, from 10 RUSD) with no RUSD: the node brings
  only its CKB reserve, about 180 CKB (browser nodes get `RUSD_RESERVE_GRANT_CKB`, 250). A requester's RUSD channel is
  opened by the requester's own node with its RUSD, and TaskFiber's node accepts it by itself: fnn could not take
  tokens from the accepting side (CKBolt's research, "dual-funded UDT channels"). When the platform's node cannot fund
  an RUSD channel (no RUSD on chain), the request answers 503 and logs `channel.platform_cannot_fund`.

### A channel from the node's own CKB ("Open channel", 2026-12-07)

"Your Fiber node" shows the node's on-chain address (copy, QR, testnet explorer), its on-chain balance (read in the
browser from the public CKB RPC, `get_cells_capacity`), its channels with TaskFiber (what it can pay and receive over
each), and **Open channel**. That channel is paid with CKB the node already holds (sent from the faucet, or left from a
grant), so no grant is asked for:

1. The browser makes a ref `own:<12 random letters and digits>` and calls `POST /api/node/channel {purpose: "requester",
   ref, shareCkb}`.
2. The app checks the share (whole CKB, at least 150: the ~100 CKB reserve plus 50 to pay with; at most 100,000), that the
   node holds the share plus 62 CKB on chain, and that the node has fewer than 3 such channels open or opening. Then
   the platform's node opens the channel with `REQUESTER_CHANNEL_CKB` (default 150 CKB) of its own, as for any setup.
3. The browser node accepts with the share; `/api/node/setup?purpose=requester&ref=own:…` answers `grantNeeded: false`
   and reports the channel ready once that very channel is.

The platform still opens every channel itself: its node never auto-accepts channels from strangers
(`FIBER_AUTO_ACCEPT_CHANNEL_CKB_FUNDING_AMOUNT: "0"` in deploy/compose.yaml), so a stranger cannot make it lock CKB in
channels it did not choose. Funding then needs no new channel when the node's ready channels can pay the budget
(`setupView` compares what the node can send with the budget). The share rules live in `server/domain/own-channel.ts`,
used by the server and the form alike. Measured on local testnet (scripts/e2e/own-channel-flow.mjs): 232 CKB on chain
in 32 s, the channel ready 29 s after "Open channel" in Chrome (75 s in the iPhone profile), the project funded over
it 4.5 s later.

Channel requests for one node run one at a time (a lock in the app process, like the one around transfers), so
requests sent together cannot get past the limit of 3. The engine links a ready channel to a request only when that
request's own channel is no longer waiting for the node's accept, so a request whose page was reloaded before it
accepted does not take another request's channel.

Known gaps, found by the independent review (2026-12-07) and left as they are for testnet:

- A node id is not proven at registration. Another account could register the same node id and use up its limit with
  requests the node never accepts; each lapses after 10 minutes.
- The share the node accepts with is not checked against the share it asked for.
- Nothing caps the platform's CKB held in all own channels together. A mainnet version would need that cap, and proof
  of the node key at registration.

### Funding (requester → platform escrow)

```mermaid
sequenceDiagram
  autonumber
  participant R as Requester browser node
  participant A as TaskFiber app
  participant F as Platform fnn
  R->>A: POST /api/projects/:id/funding
  A->>F: new_invoice {amount: budget, currency: Fibt, expiry: 3600,<br/>payment_preimage: random, hash_algorithm: sha256}
  A-->>R: invoice
  R->>F: send_payment {invoice} over the requester's channel
  loop engine every 2 s
    A->>F: get_invoice {payment_hash}
  end
  F-->>A: status Paid
  A->>A: ledger +funding · project → active
```

Any Fiber node with a route to the platform can pay the same invoice. The app shows it as text and as a QR code.

### Batch payout (platform → worker)

```mermaid
sequenceDiagram
  autonumber
  participant W as Worker browser node
  participant A as TaskFiber app
  participant F as Platform fnn
  W->>A: POST /api/batches/:id/submit {answers}
  A->>A: QC: gold ok? rolling accuracy ≥ 80%?<br/>passed → labels valid, payout(amount = labels × price)
  A-->>W: passed, payout #p awaiting invoice
  W->>W: new_invoice {amount, currency: Fibt, payment_preimage: random,<br/>expiry: 3600, hash_algorithm: sha256}
  W->>A: POST /api/payouts/:p/invoice {invoice}
  A->>F: parse_invoice: amount, currency and payee must match
  A->>F: send_payment {invoice, max_fee_amount, tlc_expiry_limit: 420 min}<br/>(get_payment first: idempotent, CKBolt payInvoice)
  loop until final
    A->>F: get_payment {payment_hash}
  end
  F-->>A: Success + payment_preimage
  A->>A: sha256(preimage) == payment_hash → payout paid,<br/>ledger reward + fee, results of this batch become releasable
  A-->>W: paid, hash, preimage
```

- **Offline worker.** If the worker's tab is closed, the payout waits in `awaiting_invoice`. The worker's page asks for
  every waiting payout whenever the node runs.
- **Pre-flight.** Before sending, the app checks with `list_peers` that the worker's node is connected. If not, the
  payout stays `ready` and is retried. Spike S3 showed that an offline payee fails fast ("no path found", 40 ms) and
  locks nothing.
- **`tlc_expiry_limit` is always set.** Without it, fnn adds a random expiry of up to 14 days (spike S2). 420 minutes
  is the smallest value fnn accepts above its 4 h random reserve plus the payee's final expiry delta.
- **Retries.** A failed payment is retried with backoff (5 s, 30 s, 2 min, 10 min, then every 30 min). The invoice is
  reused while it is valid; after that, the worker's page is asked for a new one.

### Refund (platform → requester)

```mermaid
sequenceDiagram
  autonumber
  participant R as Requester browser node
  participant A as TaskFiber app
  participant F as Platform fnn
  R->>A: POST /api/projects/:id/close
  A->>A: stop issuing batches, wait for open batches to finish or expire<br/>refund = available balance
  A-->>R: refund #r awaiting invoice (amount)
  R->>R: new_invoice {amount}
  R->>A: POST /api/refunds/:r/invoice {invoice}
  A->>F: send_payment {invoice, tlc_expiry_limit} (same path as payouts)
  F-->>A: Success + preimage
  A->>A: ledger −refund · project → closed
```

The refund travels back through the requester's own channel. The platform's side of that channel holds what the
requester paid in, so the route exists.

## Verification state machines

### Worker on a project

```mermaid
stateDiagram-v2
  [*] --> Qualifying: start qualification (10 gold)
  Qualifying --> Failed: < 8/10
  Qualifying --> Active: ≥ 8/10 (accuracy = score)
  Active --> Active: batch submitted, accuracy ≥ 80%<br/>(tier high ≥ 90% / medium)
  Active --> Blocked: accuracy < 80%<br/>(gold miss or audit miss)
  Failed --> [*]
  Blocked --> [*]
```

### Batch

```mermaid
stateDiagram-v2
  [*] --> Open: issue (18 real + 2 gold, reserve budget)
  Open --> Expired: TTL 30 min passed (release reservation, items back to queue)
  Open --> Submitted: answers received (once; a second submit is refused)
  Submitted --> Failed: a gold answer wrong OR accuracy < 80%<br/>(labels discarded, reservation released)
  Submitted --> Passed: both gold correct AND accuracy ≥ 80%<br/>(labels valid, payout created)
  Passed --> Paid: Fiber payment Success (preimage checked)
  Passed --> Passed: payment failed → retry with backoff
  Expired --> [*]
  Failed --> [*]
  Paid --> [*]
```

### Item

```mermaid
stateDiagram-v2
  [*] --> NeedsFirst
  NeedsFirst --> Final: 1st label, high trust, not audited<br/>("1 high-trust")
  NeedsFirst --> NeedsSecond: 1st label, high trust, audited (20%)
  NeedsFirst --> NeedsSecond: 1st label, medium trust
  NeedsSecond --> Final: 2nd label agrees ("2/2")
  NeedsSecond --> NeedsThird: 2nd label disagrees<br/>(audit: first worker gets a miss)
  NeedsThird --> Final: 3rd label → trust-weighted majority ("2/3 tiebreak")
  NeedsThird --> NeedsReview: all three differ ("needs review")
  NeedsSecond --> Final: project closes<br/>("1 label, unconfirmed")
  NeedsThird --> NeedsReview: project closes (two labels differ)
  NeedsReview --> Final: requester picks the label
  Final --> [*]
```

- A label moves an item only when its batch passes.
- The item is **released** to the requester when it is Final and every label that produced it has a paid payout.

## Security and custody

- **Worker funds are not held by the platform.**
  - Each payout lands in a channel between the platform and the worker's own node.
  - The worker can close it to their own CKB address at any time; that is the vendored CKBolt withdraw.
  - The platform holds only the requester's unspent budget.
- **The requester's escrow is custodial.** The funded budget sits in the platform node's channel balance until it is
  spent or refunded. This is stated in the UI and the submission. The trust-minimised alternative, hold invoices
  settled per tranche (spike S2), is a should-have.
- **The browser node has no watchtower.**
  - If the platform force-closed a channel with an old state while the worker's tab was closed, the worker could not
    respond.
  - Mitigation: the platform is the operator of the marketplace, and the testnet amounts are small.
  - Known limitation, listed in the submission.
- **Keys.**
  - Browser node keys are generated in the browser and encrypted with the user's password (scrypt + AES-GCM, CKBolt
    keystore). They never leave the browser.
  - The platform's fnn key and the grant wallet key live in `.env` or files that git ignores. Testnet only.
- **Sessions.**
  - A random 32-byte token in an httpOnly, SameSite=Lax cookie; only its SHA-256 is stored.
  - Admin pages need `ADMIN_TOKEN`.
  - POST routes check the `Origin` header against the app's own origin.
- **API keys.** Stored as SHA-256 only, shown once, revocable. A key cannot manage keys or the webhook (403), so a
  leaked key cannot lock its owner out or redirect the events.
- **Webhooks.** https only, signed with HMAC-SHA256 over `<time>.<body>` (the receiver refuses old times). Every
  address the host resolves to must be public, checked at connection time, so DNS rebinding cannot reach the platform's
  own network (fnn RPC, the Docker network, cloud metadata). Redirects are not followed.
- **Grant abuse.** One grant per node and purpose, only after qualification (worker) or project creation (requester),
  with a per-IP rate limit and a daily cap. On mainnet this would be replaced by the worker funding their own reserve,
  or by a Fiber LSP once one exists (PRIOR_ART.md).
- **Invoice checks.** Before paying, the app parses the invoice with the platform node and requires:
  - the amount, network and asset (CKB) to match;
  - the payee to be the worker's registered node, when the invoice names one;
  - the invoice not to be expired.
- **Idempotency.**
  - A payout is keyed by its batch; a refund by its project and sequence.
  - `payInvoice` reads `get_payment` before `send_payment`, so a retry after a crash never pays twice. fnn also refuses
    a second payment for a hash that is in flight or succeeded.
  - Ledger rows and state changes are written in one SQLite transaction.
- **fnn RPC is never exposed.** It listens on the Docker network or 127.0.0.1 only. Browsers reach the platform node
  only by its P2P WebSocket.

## Reuse from CKBolt (allowed by the organiser, disclosed)

The organiser (neon) confirmed to TEX Labs on 2026-11-30 that TaskFiber may reuse CKBolt's infrastructure and code, as
long as TaskFiber is presented as a separate project. The reused files are copied byte for byte by
`scripts/vendor-ckbolt.mjs` into `vendor/ckbolt/`, with each file's source commit and SHA-256 in `manifest.json`.

| From | What | Used for |
| --- | --- | --- |
| ckbolt-hub `src/infrastructure/fiber/` and the files it imports | fnn JSON-RPC client, zod schemas, mappers, error types, `FiberRpcAdapter` | `FiberPayments`: invoices, payments, channels, peers |
| ckbolt-web `lib/wallets/fiber-browser/` and the files it imports | fiber-js loader and adapter, node controller, keystore, isolation check, node lock, channel accept, CKB RPC balance reader, address encoding, withdraw | The browser Fiber node of workers and requesters |
| ckbolt-web `components/app/fiber-node/use-*.ts` | React hooks: node key, controller, node data, polling | The node panel |

Everything else is written for TaskFiber:
- the marketplace, the verification engine, the escrow ledger, the engine jobs;
- the UI, the grant sender, the seed and the simulator.
