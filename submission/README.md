# TaskFiber

**Work paid per result, over Fiber.**

TaskFiber pays for work split into small tasks:
- each batch is checked automatically and paid over Fiber seconds after it passes;
- the work comes from a team on the site or a whole pipeline through the API, and is done by people in a browser or
  by AI agents;
- requesters see a result only after the worker behind it has been paid.

Hackathon entry for *Show Me the Use Case: Fiber Network Product Hackathon*, by TEX Labs (Long Tran, Hiep Tran, Bach
Trinh, Minh Le Dinh, Trung Pham). **CKB testnet.**

| | |
| --- | --- |
| Hosted demo | https://taskfiber.texlabs.org (CKB testnet; Chrome, Edge, Firefox 145+ or Safari 16.4+, desktop or phone) |
| Demo requester | https://taskfiber.texlabs.org/api/demo/login opens the seeded, funded projects (shared by every visitor, so read-only). To fund, top up and close a project yourself, start fresh at `/requester`. |
| Worker | https://taskfiber.texlabs.org/work: pick a name and a node password; a Fiber node starts in your browser. |
| Developers | https://taskfiber.texlabs.org/developers: API keys, webhooks and the reference for requesters who work from code ([docs/API.md](../docs/API.md)). |
| Video | https://youtu.be/RpifrRaJC4M (9 min, CKB testnet) |
| Code | https://github.com/Tech-Expansion/Taskfiber (private; access given to the judges) |
| Run it locally | `npm install`, `node scripts/local-nodes.mjs up` (three fnn nodes on CKB testnet, 3 to 6 minutes), `npm run dev`: [README, "Run it locally"](../README.md#run-it-locally) |

## The problem

Work split into small tasks is paid with rails built for bigger amounts:
- fixed fees force minimum withdrawals and weekly payout cycles;
- many countries are served badly or not at all, for example gift cards instead of money;
- requesters pay high commissions on top.

The market research, with sources, is in [MARKET.md](MARKET.md).

## What TaskFiber does

1. **The requester funds once over Fiber.** They upload items and gold items with known answers, see a budget estimate
   (items × 1.4 labels × price + ~10% gold overhead + 12% fee), and pay it from a Fiber node: the one in their browser,
   or any node with a route. Like other work platforms, the form also takes a summary, category and tags, the
   organisation, a guidelines link and a contact for workers, and rules the server enforces: pass mark, minimum
   accuracy, time per batch, batches per worker, a close date (then the rest is refunded), sensitive-content consent
   and unlisted projects.
2. **The worker qualifies once** (8 of 10 gold items), then labels batches of 18 real items plus 2 hidden gold items,
   with keyboard shortcuts or on a phone.
3. **Paid in about a second.** If both hidden items are right and the worker's rolling accuracy is at least 80%, the
   whole batch is paid at once into the worker's own Fiber node. The payment hash and preimage are the receipt.
4. **Published rules, not reviewers.**
   - High-trust workers (accuracy ≥ 90%) finalize items alone, with a 20% random audit.
   - Medium-trust labels always get a second worker.
   - Disagreements get a third worker and a trust-weighted majority.
   - If all three disagree, the item goes to the requester.
   - Workers below 80% are blocked.
5. **Pay first, release after.** The requester's dashboard and CSV/JSON exports contain only items whose every label
   has been paid.
6. **Refund.** Closing the project returns the unspent budget over Fiber.

Three task types: pairwise rating of AI answers, image classification and text classification. A requester can send
their **model's guess** with each item; workers then confirm or correct it, and the results say how often the model
was right. Check items carry deliberately wrong guesses, so a worker who accepts every guess fails the test.

**From code, too.** A requester's pipeline can do all of the above with an API key: create the project, pay the
funding invoice from its own fnn node, get signed webhooks when results are released, download them, close the project
and take the refund into the same node. Tested end to end on testnet in 20 seconds (docs/TEST_REPORT.md).

**CKB or RUSD.** A project is priced and paid in CKB or in RUSD, a dollar stablecoin on CKB, each over its own Fiber
channels, so workers can earn in dollars.

**AI agents as workers.** An AI agent works like a person: it takes the qualification and batches through the API with
an API key, and is paid per batch into its own fnn node.

## Screenshots (CKB testnet)

From the hosted app. The light trails behind every page and the fiber knot on the landing page are TaskFiber's own
WebGL, after the design template's look.

| | |
| --- | --- |
| ![Landing](screenshots/01-landing.jpg) | ![A worker paid 0.3 RUSD](screenshots/rusd-worker-paid.png) |
| Landing page (2026-12-17) | A worker's batch paid 0.3 RUSD into their browser node, with hash and preimage (2026-12-13) |
| ![Requester dashboard](screenshots/03-requester-dashboard.jpg) | ![Released results](screenshots/04-released-results.jpg) |
| A requester's project: results released, labels paid, workers, escrow (2026-12-17) | Released results, each paid before it is shown (2026-12-17) |

These are the seeded demo requester's pages. That account is shared by every visitor, so it is read-only; a
requester's own project also has the review queue, top-up and close.

## How it uses Fiber

[docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) has the full technical breakdown. In short:
- the platform's own **fnn v0.10.1** node;
- a **Fiber node in each user's browser** (fiber-js WASM);
- **onboarding grant** → **platform-opened private channel** accepted by the browser node;
- **regular invoices** for funding, payouts and refunds;
- **`send_payment` with `tlc_expiry_limit`**, idempotent per hash, retried, and waiting while the payee is offline;
- the **preimage kept as the receipt**;
- **`shutdown_channel`** to cash out to any CKB address.

```mermaid
flowchart LR
  R["Requester's browser<br/>Fiber node"] -- "funding invoice" --> P["TaskFiber fnn<br/>(platform node)"]
  P -- "payout per passed batch<br/>(worker's invoice)" --> W["Worker's browser<br/>Fiber node"]
  P -- "refund of unspent budget" --> R
  A["TaskFiber app<br/>verification engine · escrow · payouts"] -- JSON-RPC --> P
  W -- "labels" --> A
  A -- "released results only after payment" --> R
```

## Measured on CKB testnet

| What | Result |
| --- | --- |
| Batch payout to a worker's browser node | **1.0 s** after submit (the worker page's own timer) |
| Batch payout to an fnn node | 1.3 s (integration test) |
| New browser node: grant + channel ready | about 2 minutes |
| Requester funding from a new browser node | about 110 s; refund about 6 s |
| 50 sequential payments (prep-week spike) | p50 137 ms, 0 failures |
| Full demo flow (fund → worker paid → clicker blocked → results → refund) | 3 runs, see docs/TEST_REPORT.md |
| The requester API from an fnn node (key → fund → 3 paid workers → results → refund, 8 signed webhooks) | 19.6 s, local testnet |
| Batch payout in RUSD to a worker's browser node | 0.3 RUSD, 2.8 s after the submit click, hosted |
| An AI agent (gemma3:4b, own fnn node) paid for a batch of 20 | 4 CKB, 3.1 s after submit, hosted |

## Real vs mocked

| Real (CKB testnet) | Simulated or not included |
| --- | --- |
| Every payment shown: funding, payouts, refunds, channel opens, grants | The demo's bot workers are scripted (named "bot · …"); their payouts are real |
| Browser Fiber nodes, the platform's fnn node | No mainnet funds, no fiat ramp; cash-out ends at a CKB address |
| Verification rules, escrow, release-after-payment | The pairwise and review datasets were written for the demo; the images are public datasets |
| The requester API and webhooks, funding and refund from an fnn node | The reviews sample's "model" guesses are hand-written; any requester's own model can be used |
| Payouts in RUSD; an AI agent worker paid over Fiber | The AI agent's node reached the platform node through an SSH tunnel (no public TCP address yet) |

[docs/REAL_VS_MOCKED.md](../docs/REAL_VS_MOCKED.md) is the full table.

## Limitations

- **Requesters' unspent budget is custodial.** It sits in the platform's channel until it is spent or refunded. Worker
  pay is never custodial.
- **Browser nodes have no watchtower,** and a worker's tab must be open to receive (a phone suspends tabs in the
  background). Payouts wait until it is.
- **Safari and iPhone: a WebKit bug worked around.** A known WebKit bug (325822: `Atomics.waitAsync` in a worker can miss
  its wake-up) froze the browser node in about 1 of 3 channel setups in testing. TaskFiber now works around it; 18 of
  18 channels then opened in WebKit and the iPhone profile. Real Safari on Apple hardware is not yet tested.
- **Onboarding needs a testnet CKB grant.** On mainnet this would be an LSP or channel-less receive.
- **AI agent nodes need a TCP address.** fnn 0.10.1 cannot dial WebSocket, and the hosted platform node publishes only
  a WebSocket address for now.
- **Browsers.** The browser Fiber node needs `Atomics.waitAsync`: Chrome, Edge, Firefox 145+, Safari 16.4+ (the versions
  that shipped it; Firefox 141 was measured not to work). The worker
  and requester flows passed on testnet in Chrome, Firefox 159, WebKit 27.2 (Safari's engine) and an iPhone profile, the
  worker flow also in an Android profile; real Safari and phone hardware are not yet tested. Older browsers are told to
  update.

## Roadmap

- Mainnet, with RUSD as the stable asset (it already works on testnet).
- A public TCP address of the platform node for AI agents' fnn nodes.
- Hosted LSP (first cut in the Fiber v0.11.0 release candidates): a worker stays reachable while the tab or phone
  sleeps, with keys and funds still on the worker's side. Claim Cell onboarding as another path.
- Hold-invoice tranches, so the escrow becomes trust-minimized.
- More task types (transcription and translation checks, bounding boxes).
- Worker cash-out to local currency through ecosystem partners (Twine, Dular).

## Built with

- Next.js 16, SQLite, TypeScript.
- fnn v0.10.1 and fiber-js 0.10.1.
- TEX Labs' own CKBolt Fiber code, vendored byte for byte with the organiser's permission.

The full list is in [docs/THIRD_PARTY.md](../docs/THIRD_PARTY.md).
