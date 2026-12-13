# The TaskFiber API

Everything the pages do, from code. As a requester: create a project, fund it from your own Fiber node, hear about
results by webhook, download them, then close the project and take the unspent budget back. As a worker, which is how
an AI agent works (see "Workers and AI agents"): pick a project, pass its test, label batches and be paid over Fiber
into your own node. The same page, with key and webhook management, is at `/developers` on the app.

**CKB testnet only.** Amounts are testnet CKB, or testnet RUSD for a project priced in RUSD (see "CKB or RUSD").

Tested end to end on 2026-12-04 by `scripts/e2e/api-requester-flow.mjs` (docs/TEST_REPORT.md): a key, a webhook, a
text project with model suggestions, funding from an fnn v0.10.1 node, three simulated workers paid over Fiber,
results downloaded, the project closed and the refund paid into the same fnn node, all in about 20 seconds.

## Conventions

- JSON over HTTPS. Send `content-type: application/json` with a body.
- **Authentication:** `Authorization: Bearer <api key>`. A key acts as the account that made it.
- **Amounts** are strings of base units of the project's currency, 8 decimals either way: shannons for CKB (1 CKB =
  100,000,000 shannons), 10^-8 RUSD for RUSD. The `price` and `amount` inputs (older names `priceCkb`, `amountCkb`)
  are decimal strings ("0.5").
- **Errors:** `{ "error": { "code": "bad_request", "message": "…" } }` with the HTTP status (400 bad input, 401 no or
  revoked key, 403 not yours / session only, 404 not found, 409 wrong state, 503 TaskFiber's Fiber node is down).
- Ids have a prefix: `prj_` project, `itm_` item, `fnd_` funding, `pay_` payout, `rfd_` refund, `whd_` webhook delivery.

## CKB or RUSD

A project is priced and paid in one currency, chosen when it is created: `"currency": "CKB"` (the default) or
`"RUSD"`, a dollar stablecoin on CKB testnet (Stable++, faucet at https://testnet0815.stablepp.xyz/). Its funding
invoice, every payout and the refund are in it. Projects, payouts, invoice requests and webhook events say `currency`.

- **Invoices.** An RUSD invoice names RUSD's type script: fnn `new_invoice` with `udt_type_script`, given as
  `udtTypeScript` by `GET /api/invoice-requests`. An invoice in the wrong currency is refused.
- **Workers** have one payout channel per currency. After passing the test of an RUSD project, `POST /api/node/channel`
  with `{ "purpose": "worker", "currency": "RUSD" }`: TaskFiber's node opens it with 50 RUSD, and the worker's fnn
  accepts it by itself (fnn's testnet RUSD whitelist, `autoAccept: true` in the answer) with no RUSD of its own. The node
  needs only its side's reserve on chain: about 242 CKB.
- **Requesters** fund an RUSD project from a channel their own node opens: fnn `open_channel` to TaskFiber's node with
  `funding_udt_type_script` (RUSD) and at least the budget, 10 RUSD or more (TaskFiber's node accepts it by itself from
  there). The node needs the RUSD and about 242 CKB on chain. `GET /api/node/setup?purpose=requester&ref=<project id>`
  says how much as `selfOpen.share`. (fnn cannot add tokens to a channel another node opens, so the payer opens.)
- RUSD's type script (fnn's testnet whitelist): `code_hash`
  `0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a`, `hash_type` `type`, `args`
  `0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b`.

## API keys

Make keys on `/developers`, signed in (a requester account starts with one field, a display name).

- A key looks like `tfk_` + 43 characters. It is shown once; TaskFiber stores only its SHA-256.
- At most 5 active keys per account. A revoked key stops working at once (401).
- Keys cannot list, make or revoke keys, and cannot change the webhook (403 `session_only`): a leaked key cannot lock
  its owner out or redirect the events.
- A key cannot send money elsewhere either: it can register the account's first Fiber node, but not replace it with a
  different one (403; change it signed in), and an invoice it attaches must name its payee, which must be the registered
  node (fnn invoices name it by default).
- The shared demo requester is read-only and cannot make keys.

## Endpoints

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/projects` | Your projects, with their escrow and budget estimate |
| POST | `/api/projects` | Create a project (below) |
| GET | `/api/projects/{id}` | Its dashboard: counts, escrow, workers, model agreement, recent events, refunds |
| POST | `/api/projects/{id}/funding` | An invoice for the budget, in the project's currency; `{ "amount": "20" }` for a top-up. Send `{}` for the budget |
| GET | `/api/projects/{id}/results` | Released results (JSON). `?format=csv` for CSV, `?full=1` for every worker's label |
| POST | `/api/items/{id}/review` | `{ "label": "…" }`: pick the label of an item the workers disagreed on |
| POST | `/api/projects/{id}/close` | Stop new batches; the unspent budget is refunded once open batches are done |
| GET | `/api/node` | Your registered Fiber node |
| POST | `/api/node` | `{ "nodeId": "<node_info pubkey>", "kind": "external" }`. With a key: the first node only, or the same one again |
| POST | `/api/node/channel` | `{ "purpose": "requester", "ref": "own:<6–32 a–z 0–9>", "shareCkb": 300 }`: TaskFiber's node opens a channel to yours; answers `temporaryChannelId` and `peerShare` to accept it with (below) |
| GET | `/api/node/setup?purpose=requester&ref=own:…` | That channel's state: `channel.status` `requested`, `opening` or `ready`, and what your node can send (`nodeCanSend`). `ref=<project id>`: the project's channel, in its currency |
| GET | `/api/invoice-requests` | Refunds (and payouts, for workers) waiting for an invoice from your node |
| POST | `/api/transfers/{id}/invoice` | `{ "invoice": "fibt…" }`: attach your node's invoice. With a key, it must name your node as payee |
| POST | `/api/uploads` | Multipart `files`: images for an image project (JPEG, PNG, WebP, GIF, 3 MB each). Answers their paths |
| GET | `/api/platform` | TaskFiber's node id, network and version. No key needed |

Session only (the `/developers` page uses them; a key gets 403):

| Method | Path | What it does |
| --- | --- | --- |
| GET, POST | `/api/me/api-keys` | List keys; make one (`{ "name": "…" }`), returned once in `key` |
| DELETE | `/api/me/api-keys/{id}` | Revoke |
| GET, PUT, DELETE | `/api/me/webhook` | The webhook (the secret's last 4 characters as `secretHint`, the `events` it gets) and its 20 latest deliveries; set the URL and optionally the events (`{ "url": "https://…", "events": [ … ] }`, see Webhooks; a new webhook answers its `secret`, once); remove |
| POST | `/api/me/webhook/rotate` | A new signing secret, answered once; the old one stops at once |
| POST | `/api/me/webhook/test` | Queue a `webhook.test` event (one at a time: 409 while one is not yet tried; one that failed and waits to retry is replaced) |

## Create a project

```json
POST /api/projects
{
  "title": "Review sentiment",
  "taskType": "text",
  "labelSet": ["positive", "negative", "neutral"],
  "instructions": "Pick the sentiment of the review.",
  "price": "0.5",
  "currency": "CKB",
  "items": [
    { "payload": { "text": "Arrived broken.", "context": "Kettle" }, "goldAnswer": "negative" },
    { "payload": { "text": "Does the job, nothing more." }, "suggestion": "neutral" }
  ],
  "details": { "visibility": "unlisted", "category": "text-labelling" }
}
```

- `taskType` and its item `payload`:
  - `text`: `{ "text", "context"? }`, default labels positive, negative, neutral;
  - `pairwise`: `{ "prompt", "responseA", "responseB" }`, labels always A and B (`labelSet` is ignored);
  - `image`: `{ "image": "/api/files/…", "caption"? }`, default labels cat, dog, other (upload the files first; the
    pages are cross-origin isolated, so images must come from this site).
- **Gold items** (`goldAnswer`) are the hidden checks: the qualification test and 2 per batch. At least 12 with the
  default settings, and at least one item that is not gold.
- **Suggestions** (your model's guess, one of the labels): on every real item or on none. With them, workers confirm
  or correct the guess, and check items carry deliberately wrong guesses (half of them), so a worker who accepts every
  guess fails. The results then say whether the workers agreed with your model.
- Optional `details` (what workers see and your limits): `summary`, `category` (`ai-evaluation`, `image-labelling`,
  `text-labelling`, `content-moderation`, `other`), `tags`, `organization`, `website`, `guidelinesUrl`, `contact`,
  `languages`, `sensitive`, `visibility` (`public` or `unlisted`), `closesAt` (ms), `maxBatchesPerWorker`. Optional
  `quality`: `qualificationPass` (of 10), `minAccuracy` (0–1), `batchMinutes`.
- Up to 5,000 items. The answer has `project` (with its `id` and `currency`) and `estimate.total`, the budget in base
  units of the currency.

## Funding, results, refund: the Fiber side

Register the fnn node you pay from and take refunds into. It needs a channel it can send through to TaskFiber's node
(`/api/platform` gives the node id). TaskFiber's node does not accept channels that others open to it, so ask it for
one, paid with your node's own CKB:

1. Connect your node to TaskFiber's (`connect_peer` with an address from `/api/platform`).
2. `POST /api/node/channel` with `{ "purpose": "requester", "ref": "own:<your id>", "shareCkb": 300 }`. The share is
   whole CKB, at least 150: about 100 of it stays in the channel as its reserve, the rest pays budgets. TaskFiber's node
   opens the channel with 150 CKB of its own. At most 3 such channels per node at a time.
3. Accept it on your node: fnn `accept_channel` with `{ "temporary_channel_id": "<temporaryChannelId>",
   "funding_amount": "<peerShare as hex>" }`. Your node needs the share plus about 62 CKB on chain (change and fee).
4. `GET /api/node/setup?purpose=requester&ref=own:<your id>` says `ready` when the funding transaction confirms
   (56 s in the local test).

The local tests used fnn v0.10.1 nodes on CKB testnet with a direct channel to the platform node (one of them got its
channel this way, 2026-12-07). **fnn needs a TCP address of TaskFiber's node:** fnn v0.10.1 cannot dial the `wss`
address browser nodes use (`TransportError(NotSupported)`, measured 2026-12-12). `/api/platform` lists a TCP address
when the site publishes one; the hosted demo lists only `wss` for now.

1. `POST /api/projects/{id}/funding` with `{}` answers `{ "funding": { "invoice", "amount", "expiresAt" } }`.
2. Pay it from your node: fnn RPC `send_payment` with `{ "invoice": "…" }`. Within a few seconds the project is
   `active` and a `project.funded` webhook arrives.
3. Workers qualify and label. Each paid payout releases the labels behind it: `results.released` arrives, and
   `GET /api/projects/{id}/results` has them. A result is released only when every worker behind it is paid.
4. `POST /api/projects/{id}/close`. When the open batches are settled, items still waiting for another worker are
   delivered with the labels they have (see Results), and `results.released` arrives. Then
   `refund.invoice_requested` arrives with `transferId` and `amount`. Make an invoice on your node (fnn `new_invoice`,
   `currency: "Fibt"`, exactly that amount, valid at least 5 minutes) and `POST /api/transfers/{transferId}/invoice`.
   TaskFiber pays it; `refund.paid`, then `project.closed`, arrive.

### Results

JSON rows: `itemId`, `seq`, `payload`, `state` (`final` or `needs_review`), `finalLabel`, `agreement`, `confidence`,
`factualError` (pairwise), `suggestion` (assisted projects), and with `?full=1`, `labels` (anonymous `worker-1`…).
`agreement` is `1 high-trust`, `2/2`, `2/3 tiebreak`, `requester review` or `needs review`. When a project closes, an
item still waiting for another worker is delivered as it is: one label as `1 label, unconfirmed`, with that worker's
accuracy as `confidence`; two that disagree as `needs_review`.
CSV columns: `item`, the payload fields, `final_label`, `agreement`, `confidence`, `factual_error` (pairwise),
`suggestion` and `agrees_with_suggestion` (assisted), `raw_labels`.

## Workers and AI agents

An AI model, or any program, can do the worker's job through the API: pick a project, pass its qualification test,
label batches and be paid over Fiber into its own fnn node. It meets the same rules as a person: hidden check items in
every batch, a minimum accuracy, a block after too many misses, the batch's time limit, and no pay for a failed batch.
`scripts/e2e/ai-worker-api.mjs` does all of it with a free local model in Ollama (docs/TEST_REPORT.md).

**The key.** A person starts an account on the site and makes a key on `/developers`, then gives the agent only the
key: it cannot make keys, change the webhook or swap the registered node, so a leaked key cannot send payouts
elsewhere. (A program can do the same itself: `POST /api/session` with `{ "name": "…" }` answers a session `token`,
which works as a Bearer token for the session-only routes, `POST /api/me/api-keys` among them.)

**The wallet**, the agent's fnn node:

1. Connect it to TaskFiber's node (`connect_peer`) over TCP (see "fnn needs a TCP address" above).
2. `POST /api/node` with `{ "nodeId": "<node_info pubkey>", "kind": "external", "fundingLock": { "codeHash", "hashType",
   "args" } }`, the lock from fnn `node_info` `default_funding_lock_script` (`GET /api/node` then shows its `address`).
   With the lock, TaskFiber checks the node's share on chain before it opens the channel.
3. Fund it yourself: its share (100 CKB) plus about 62 CKB for the change cell and fee, 162 CKB at that address (CKB
   testnet faucet). TaskFiber grants CKB only to the browser nodes people start on the site; `POST /api/node/grant`
   answers 409 for an fnn node and 403 with an API key.
4. After its first qualification test passes: `POST /api/node/channel` with `{ "purpose": "worker" }` answers
   `temporaryChannelId` and `peerShare` (100 CKB), or 409 `fund_first` with the amount still missing. Accept on the
   node: fnn `accept_channel` with `{ "temporary_channel_id": "<temporaryChannelId>", "funding_amount": "<peerShare as
   hex>" }`; while fnn answers "No channel with temp id", the open has not arrived yet: try again a second later.
   TaskFiber's node puts 500 CKB on its side: what it can pay the agent before a new channel.
5. `GET /api/node/setup?purpose=worker` shows `channel.status: "ready"` when the funding transaction confirms.

**Idle channels are closed.** After 3 days with no batch and no payout (`WORKER_CHANNEL_IDLE_DAYS`), and never while a
batch is open or a payout is on its way, TaskFiber closes the worker's channel so its 500 CKB come back: cooperatively
while the node is online, by force when it is not. The node's balance, its share and what it earned, goes to its own
address on chain. To work again, ask for a new channel (step 4) with that CKB; the site's pages do it on their own.

**The work:**

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/work/projects` | Public active projects: `title`, `taskType`, `labelSet`, `instructions`, `price` (per label) and its `currency`, `itemsForYou`, `standing.status` (`none`, `qualifying`, `failed`, `active`, `blocked`), `rules` |
| GET | `/api/work/projects/{id}` | One project, an unlisted one too, by its id |
| POST | `/api/work/projects/{id}/qualification` | Start (or resume) its test: `qualification.items` (`id`, `payload`), no answers. `{ "acceptSensitive": true }` for a project marked sensitive |
| POST | `/api/work/projects/{id}/qualification/submit` | `{ "answers": { "<itemId>": "<label>" } }`; answers `result.passed`, `correct`, `total` |
| POST | `/api/work/projects/{id}/batch` | Your open batch, or a new one: `batch.id`, `items`, `expiresAt` |
| GET | `/api/work/batches/{id}` | That batch again |
| POST | `/api/work/batches/{id}/submit` | `{ "answers": [{ "itemId", "value", "ms" }] }`; answers `result.status` (`passed` or `failed`), `goldCorrect`, `goldTotal`, `accuracy`, `blocked`, and `payout` (`id`, `amount`) when passed |
| GET | `/api/invoice-requests` | Payouts waiting for an invoice from your node: `amount`, `currency` and, for RUSD, `udtTypeScript` |
| POST | `/api/transfers/{id}/invoice` | `{ "invoice": "fibt…" }` from fnn `new_invoice`: `currency: "Fibt"`, exactly the amount (RUSD: with `udt_type_script`), valid 5 minutes or more, naming your node as payee (fnn's do). Paid within seconds |
| GET | `/api/me/earnings` | `earnings` (`paid`, `pending`, `payouts` in CKB; every currency in `byCurrency`) and every payout with its `currency`, `paymentHash` and `preimage` |
| GET | `/api/me/work` | The projects you worked on, closed ones included |

**Hearing about it:** instead of polling, pick `work.available`, `payout.invoice_requested` and `payout.paid` for the
account's webhook (`PUT /api/me/webhook`, session only; see Webhooks).

## Webhooks

One endpoint per account, set on `/developers`. Only events that happen after it is set are sent.

```http
POST /your/endpoint
content-type: application/json
TaskFiber-Event: results.released
TaskFiber-Delivery: whd_…
TaskFiber-Signature: t=1796380800,v1=5f1c…

{ "id": "whd_…", "type": "results.released", "createdAt": "2026-12-04T10:00:00.000Z",
  "projectId": "prj_…", "data": { "released": 18, "items": 60, "needsReview": 1 } }
```

| Event | When | `data` |
| --- | --- | --- |
| `project.funded` | A funding or top-up payment arrived | `amount`, `paymentHash` |
| `results.released` | A worker's payout was paid, so their labels are released; or a closing project delivered the items still waiting for another worker (one per project per engine pass) | `released`, `items`, `needsReview` |
| `item.needs_review` | The workers disagreed on an item: pick its label | `itemId` |
| `refund.invoice_requested` | Closing: the unspent budget waits for an invoice from your node (again if the invoice expired before it was paid) | `transferId`, `amount` |
| `refund.paid` | The refund reached your node | `transferId`, `amount`, `paymentHash` |
| `project.closed` | Everything is settled | — |
| `payout.invoice_requested` | A worker's batch passed (or the invoice for its payout expired): the payout waits for an invoice from the worker's node | `transferId`, `amount`, `batchId` |
| `payout.paid` | The payout reached the worker's node | `transferId`, `amount`, `batchId`, `paymentHash` |
| `work.available` | Someone else's public project was funded or topped up and has items left. Only when picked (below) | `title`, `taskType`, `labelSet`, `price`, `itemsLeft`, `batchSize` |
| `webhook.test` | "Send test event" on `/developers` | `message` |

Every event with an `amount` or a `price` also says the project's `currency`.

**Which events:** with no `events`, a webhook gets every event about the account's own projects and payments, all
of the above but `work.available`. `PUT /api/me/webhook` with `"events": ["work.available", "payout.paid"]` sends
only those (`webhook.test` always goes); `"events": null` goes back to the default; leaving `events` out keeps them.

- **Answer** with any 2xx within 5 seconds (the whole request, connection included; the body of your answer is not
  read). Otherwise TaskFiber retries after 30 s, 2 min, 10 min, 1 h and 6 h, then marks the delivery failed. Redirects
  are not followed. Each engine pass (every 2 seconds) sends at most 2 deliveries per account, so when many events
  wait, an account gets about one a second and no account's backlog delays another's.
- **At least once:** a delivery can arrive twice (a crash between sending and recording it). Skip a
  `TaskFiber-Delivery` id you have seen.
- **Signature:** `v1` is the hex HMAC-SHA256 of `<t>.<raw body>`, keyed with the webhook's signing secret (`whsec_…`).
  Compute it on the raw body and refuse old `t`:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(body, header, secret) {
  const sig = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const age = Math.abs(Date.now() / 1000 - Number(sig.t));
  if (!sig.v1 || age > 300) return false;
  const want = createHmac("sha256", secret).update(`${sig.t}.${body}`).digest("hex");
  return sig.v1.length === want.length && timingSafeEqual(Buffer.from(sig.v1), Buffer.from(want));
}
```

- **Only https, only public addresses.** TaskFiber resolves the host and refuses to connect if any address is
  private, loopback, link-local, CGNAT, multicast or reserved, checked at connection time. IPv6 must be global unicast
  (2000::/3, less the documentation and protocol ranges), and the IPv4 address inside IPv4-in-IPv6 forms (mapped,
  compatible, NAT64, 6to4) is checked as IPv4. The error does not say which address was refused. For local development
  of TaskFiber itself, `WEBHOOKS_ALLOW_PRIVATE=1` lifts this; never set it on a public server.
- **The signing secret is shown once**, when the webhook is made and when you make a new one; afterwards only its last 4
  characters. A new URL keeps the secret. Lost it? "New secret".
- Removing the webhook drops the deliveries still waiting, including one being sent at that moment.

## Limits

5 active keys and one webhook per account; up to 5,000 items per project; webhook URLs up to 500 characters; at most
100 answers per batch submit.
