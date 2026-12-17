# TaskFiber: product requirements

Written 2026-11-30; current as of 2026-12-17.

## One line

A microtask marketplace that pays each worker over Fiber as soon as a batch of their work passes automated quality
checks, and releases results to the requester only after that payment has gone through.

## Problem

Microtasks pay roughly $0.03–$0.50 each. Payout rails built for larger amounts make that awkward:

- fixed fees (for example PayPal's ~$0.30 plus a percentage) eat small payouts, so platforms batch them;
- workers wait for minimum withdrawal thresholds ($9–$20) and weekly payout cycles;
- many countries are badly served: MTurk pays most non-US workers in Amazon.com gift cards, Remotasks pays only through
  Payoneer, and PayPal cannot receive funds in some countries (for example Nigeria);
- requesters pay high commissions: MTurk charges 20%, plus another 20% for tasks with 10 or more assignments.

These figures came from the project brief. They are re-checked, with sources, in submission/MARKET.md. One update from
that research: **Amazon Mechanical Turk closed for good on 30 September 2026** (mturk.com), so its requesters and
workers are looking for a new home.

Fiber (CKB's payment channel network) moves small amounts instantly and at near-zero cost between any two nodes. A
payout per batch of 20 items becomes possible instead of a payout per week.

## Users

1. **Requester**: an AI startup or a researcher who needs labelled data. They:
   - create a project;
   - upload items and about 50 gold items whose answers they know;
   - fund the budget once;
   - download verified results;
   - get back what was not spent.
2. **Worker**: anyone, anywhere. They:
   - pass a qualification test;
   - label items in the browser;
   - see a Fiber payment arrive after each batch that passes;
   - cash out through ecosystem tools.
3. **Operator (admin)**: the TaskFiber team. They watch projects, workers, payouts, failed payments and items that need
   review.

## Principles

- **Pay first, release results after.** The requester never sees a result before the worker who produced it has been
  paid. A result counts as paid when the Fiber payment has succeeded and the platform holds its preimage.
- **Rules decide payouts, not the requester.** Payout decisions follow the published algorithm below. The requester has
  no approve or reject button.
- **Workers pay no fee.** The requester pays worker rewards plus a 12% platform fee (configurable). There is no
  surcharge for multiple workers per item.
- **Testnet only.** All amounts are on CKB testnet. A project is priced and paid in CKB or in RUSD (a dollar
  stablecoin on CKB, testnet here); USDI is discontinued.

## Verification algorithm

This is implemented exactly as the brief gives it. Every threshold lives in one config module
(`server/domain/config.ts`).

1. **Qualification.** A new worker answers 10 gold items of the project and needs at least 8 correct to unlock real
   tasks.
2. **Batching.**
   - A batch has 20 items: 18 real and 2 hidden gold, in random order.
   - No item is ever assigned twice to the same worker.
   - Workers never see others' answers.
   - When fewer than 18 real items are left, the last batch is smaller. It still carries 2 gold items.
3. **Batch payout.** When a batch is submitted:
   - its gold items are checked and the worker's rolling accuracy is updated;
   - if both gold items are correct and the rolling accuracy is at least 80%, the whole batch is paid at once over
     Fiber;
   - otherwise the batch is not paid, and its labels are discarded;
   - if the rolling accuracy falls below 80%, the worker is blocked.
4. **Trust tiers**, from the rolling accuracy at the time of submission:
   - high: at least 90%;
   - medium: from 80% up to 90%;
   - blocked: below 80%.
5. **Label finalization per item.**
   - First label by a high-trust worker: the item is final, unless it is sampled for audit (20% rate). An audited item
     goes back to the queue for a 2nd, independent worker.
   - First label by a medium-trust worker: the item always goes back to the queue for a 2nd worker.
   - The 2nd label agrees: the item is final. It disagrees: the item goes back to the queue for a 3rd worker, and the
     final label is the trust-weighted majority.
   - All three labels differ: the item is marked "needs requester review". An item never gets more than 3 labels.
   - **The project closes** before an item gets the worker it waits for: the item is delivered with the labels it has,
     so the requester receives every label they paid for. One label: "1 label, unconfirmed", with that worker's
     accuracy as the confidence. Two that disagree: "needs requester review".
   - **Audit disagreements lower the first worker's trust score.** When an audit label differs from the first label,
     the first worker gets one miss in their rolling window, the same weight as a wrong gold answer. This is our
     reading of the rule; the weight is configurable.
6. **Pay per valid label.** A worker is paid for every label in a batch that passed, gold items included, and for audit
   and tiebreak labels as well. Pay depends on gold performance only, never on agreement with the majority.
7. **Delivered result per item.**
   - `final_label`;
   - `agreement`, one of "1 high-trust", "2/2", "2/3 tiebreak", "requester review", "1 label, unconfirmed",
     "needs review";
   - `confidence`: the trust weight behind the final label divided by the total weight of the item's labels;
   - an optional "full" export that adds the anonymized raw answers.

**Rolling accuracy** is the share of correct answers among a worker's last 20 checks on a project (configurable).
- A check is a gold answer, including the qualification answers, or an audit miss.
- A worker who has passed qualification starts with their qualification score: 8/10 is medium trust, and 9/10 or 10/10
  is high trust.

## Business model

| Line | Formula | Example: 100 items at 1 CKB per label |
| --- | --- | --- |
| Labels | items × 1.4 expected labels per item × price | 140 CKB |
| Gold overhead | about 10% of labels (2 gold items in every 20) | 14 CKB |
| Worker rewards | labels + gold overhead | 154 CKB |
| Platform fee | 12% of worker rewards | 18.48 CKB |
| **Budget to fund** | | **172.48 CKB** |

- 1.4 expected labels per item is an estimate, shown as such before funding.
- The requester is charged only for labels that were really paid: the reward plus a 12% fee on it.
- Whatever is not spent can be refunded over Fiber when the requester closes the project.

## User stories (demo scope)

### Requester

- R1. Create an account with a display name. No email and no password.
- R2. Create a project:
  - task type (pairwise rating or image classification);
  - label set and instructions;
  - price per label.
- R3. Add items by uploading CSV or JSON (pairwise) or images (classification), or by starting from a sample dataset.
  Mark the gold items and give their answers. The project needs at least 12 gold items: 10 for qualification plus 2 for
  a batch.
- R4. See the budget estimate before funding.
- R5. Fund the budget once over Fiber with the in-browser Fiber node, which gets testnet CKB from the platform and opens
  a channel. As an alternative, pay the shown invoice from any Fiber node.
- R6. Watch a live dashboard: items final, labels paid, spend versus budget, workers active and blocked, items needing
  review.
- R7. Download results as CSV or JSON, with paid results only. The full export adds anonymized raw answers.
- R8. Resolve "needs review" items by choosing the label.
- R9. Close the project and get the unspent budget refunded over Fiber, then cash out the channel to a CKB address.

### Worker

- W1. Start with a display name and get a Fiber node in the browser:
  - the key is created and encrypted with a password in this browser;
  - nothing to install.
- W2. Take the qualification test of a project (10 gold items, at least 8 to pass).
- W3. On passing, payout setup runs automatically:
  - the node gets a testnet CKB reserve grant;
  - the platform opens a payment channel to it;
  - the node accepts the channel.
- W4. Label batches with keyboard shortcuts on desktop and large tap targets on mobile.
- W5. See each batch's result right after submitting it:
  - passed: paid N CKB, with the payment hash;
  - or not paid, with the reason.
- W6. See a live earnings meter and a payout history with Fiber payment hashes and preimages.
- W7. Cash out: close the channel to the node's CKB address (vendored CKBolt withdraw), then move the funds with
  ecosystem tools (Twine, Dular, exchanges). Those tools are cited, not integrated.
- W8. Be told clearly when blocked, and why.

### Operator

- A1. Admin view:
  - projects;
  - workers with their trust, status and flags;
  - payouts, failed payments first;
  - items that need review;
  - the platform node's channels and balances.
- A2. A seed script creates one demo project per task type and 3–5 simulated workers. Some answer honestly; one clicks
  at random and gets blocked. All of them are paid with real testnet payments to a real Fiber node.

### Should-have

- S1. Anti-fraud signals:
  - too-fast answers (median under 1.5 s per item);
  - repeated patterns (one answer for over 90% of a batch).
  These are flags in the admin view, not automatic blocks.
- S2. Requester reputation stats: projects funded, refunds, review turnaround.
- S3. "Full" raw-answer export.
- S4. Hold-invoice tranche funding (tested in spike S2) as an option for requesters who want each tranche settled only
  after results are delivered.

## Non-goals (won't do in this hackathon)

- Mainnet and real funds.
- Fiat on-ramp or off-ramp. Ecosystem tools are cited only.
- Other task types: translation check, transcription check, voice recording, bounding boxes, surveys, field
  verification. These go on the roadmap.
- KYC, email login, password recovery. A lost browser keystore cannot be recovered without its backup file.
- Requester-to-worker routing without the platform in the middle (spike S4 option b). It works only with trampoline
  invoices plus hop hints, and the platform still sees every payment.
- A mobile app. The web app works on mobile browsers; the browser Fiber node needs cross-origin isolation, and Safari is
  unverified.
- Worker-side watchtowers. The worker's node is online only while the tab is open (docs/ARCHITECTURE.md, custody notes).

## Success criteria for the demo

1. A requester funds a project over Fiber from a browser node.
2. A worker passes qualification in another browser.
3. The worker completes a batch and sees the payment hash in under 5 seconds after submitting, once the channel exists.
4. The random clicker is blocked.
5. The requester downloads only paid, verified results.
6. The unspent budget is refunded over Fiber.

All six run on CKB testnet with real Fiber payments, three times in a row without manual fixes.
