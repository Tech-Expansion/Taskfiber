# Prior art and ecosystem pieces

Checked on 2026-11-30. Sources:
- talk.nervos.org search and topic JSON;
- the Fiber Showcase (www.fiber.world/showcase, 35 entries);
- results of the 2026 Fiber hackathons;
- GitHub search, the npm registry and web search.

Search terms, English: microtask, micro task, crowdwork, crowdsourcing, data labeling/labelling, annotation, bounty,
gig, freelance, task reward, payroll, dataset, human in the loop, gold standard, pay per task.

Search terms, Chinese: 众包, 微任务, 数据标注, 标注, 任务, 赏金, 悬赏.

**Result: no CKB/Fiber project, live or proposed, pays human workers for microtasks or data labelling with automated
gold-standard quality checks and per-batch Fiber payouts.** The searches for 数据标注 and 标注 returned nothing. No
Lightning product we found combines labelling, gold-item QC and per-batch payouts either.

## CKB / Nervos / Fiber, closest first

| Project | What it is | Status (date) | How TaskFiber differs |
| --- | --- | --- | --- |
| Bees Network (Spark proposal, talk.nervos.org/t/11015) | Desktop nodes run HTTP/DNS/TLS observation tasks for AI agents; paid per epoch on CKB L1 via merkle-gated cells | Rejected 2026-11-05. The committee asked who funds the pool and how observations are proven authentic | Human judgement tasks; quality proven by hidden gold items; paid per batch over Fiber, not per epoch on L1 |
| Freight on Nervos (t/11395) | SocialFi "freights" (tasks, gifts, raffles) with sponsor-funded CKB pools and app webhooks | Demo, posted 2026-11-30 | Graded work, not participation or raffles; Fiber payouts |
| CKBoost (t/8832) | Quest and campaign platform: on-chain points and badges, staff review, multisig tipping | Live; DAO milestones paid. It is the hackathon's submission platform | Automated QC, not staff review; instant Fiber payouts, not points |
| CKB Bounty Board v0 (t/8782, ckbrewards.org) | Manually reviewed CKB bounties for content, memes and referrals | Launched 2025-05; site did not respond 2026-11-30; likely merging into CKBoost | Microtasks at scale with automated review |
| PactAgent / Klaveroq (t/10173, t/10352, t/10680) | Milestone escrow for work agreements, CKB settlement with Fiber optional. AI review is advisory; a human decides | 1st place, Claw & Order (2026-04). Klaveroq beta 2026-09, returned 503 on 2026-11-30 | Thousands of tiny tasks; rules decide pay, with no dispute flow |
| NERVE Agent Marketplace | AI agents compete for jobs, paid via Fiber, with reputation NFTs | 2nd place, Claw & Order; last push 2026-06-10 | Human workers; quality from gold items, not reputation NFTs |
| 1-Tok | Agent-runtime marketplace with milestone delivery and CKB settlement | 3rd place, Claw & Order | Same as above |
| ShareCut (Spark proposal, t/11218) | A shop's Fiber node pays a promoter's cut once per sale and queues payouts for offline browser nodes | Pending (revised 2026-11-28) | Referral payouts. Its offline payout queue is a pattern worth noting |
| Dular (Spark, t/10212, t/10717) | Phone number mapped to a Fiber pubkey; M-Pesa deposits; RUSD multi-hop proof | Completed 2026-09-17. Its phase 2 *plans* "daily gig payouts" and a custodial float for offline receivers | We build the gig payout itself. Dular is a possible cash-out partner |
| FiberPayroll (Gone in 60ms submission) | Payroll over Fiber with payslips | Did not place (2026-07) | Payroll for employees, not open crowdwork with QC |
| Ideas only (t/9968, t/8644) | "Fiber escrow tasks", a "Lightning-powered Galaxy/TaskOn" | Not built | — |

Adjacent pay-per-action on Fiber, not crowdwork: Fiber Link (tipping, hosted hub plus ledger), Fiber Audio Player,
FiberTap, Trickle, Scryve tips.

TEX Labs' own Fiber products are **not** prior art for this idea, but they are the code we would reuse:
- CKBolt: Lightning↔Fiber swaps.
- Fiberfly: a tap-to-fly game that pays each collected item as a Fiber payment to the player's browser node. It is
  deployed on vps229 and uses "reserve grants" so that new players can accept the game's channel.

## Bitcoin Lightning analogues

| Project | What it is | Status |
| --- | --- | --- |
| Stakwork (Sphinx) | Lightning-paid microtask workforce. A Lightning Labs newsletter claimed "3M tasks, 171k Lightning payments in 6 months" (self-reported, undated) | Current status not verified |
| Microlancer.io | Lightning freelance and microtasks, with escrow | Launched 2022-02; status unknown |
| Gigsats | Lightning gigs | Launched 2023-02 |
| SatShoot | Nostr freelance market paid by zaps and Cashu | v0.2.0 |
| Lightning Bounties | Sats bounties on open-source issues | — |
| NIP-90 Data Vending Machines | Nostr job requests and results, paid over Lightning | Spec marked "unrecommended" (2026-06) |

None of these combines data labelling with gold-item QC and per-batch payouts. Stakwork is the closest in spirit,
and it shows the model was tried on Lightning.

## Other crypto (brief; not verified in depth)

| Project | What it is | Our note |
| --- | --- | --- |
| Sahara AI Data Services | Labellers paid in SAHARA for approved work; honeypot questions; staking against Sybils | Launched 12/2024, open 07/2025. Pays in its own token; the requester side is enterprise |
| Sapien | Mobile "AI workers" label data for crypto rewards | 2026 roadmap per Binance Research; shipping not verified |
| WURK, Rentahuman.ai | Agents hiring humans for microtasks, USDC | Press claims only, unverified |
| Alaya AI, Human Protocol, Effect AI | Crowd data and labelling | Not verified in this pass; check for MARKET.md |

## Ecosystem pieces we may integrate or cite

| Piece | Facts (2026-11-30) | Use for TaskFiber |
| --- | --- | --- |
| fnn (nervosnetwork/fiber) | Stable **v0.10.1** (2026-11-13); MIT since v0.10.0. 0.10.x cannot open new channels with older nodes. **v0.11.0-rc1** (2026-11-27) drops V1 channels and adds a hosted LSP; it is marked not for mainnet | Pin v0.10.1 for the build. Do not depend on 0.11 |
| @nervosnetwork/fiber-js | 0.10.1 (2026-11-13), MIT. A full fnn in WASM, in web workers, with IndexedDB storage. No watchtower | The worker's browser node (option S3-b) |
| fiber-pay SDK (RetricSu/fiber-pay) | npm 0.3.3 (2026-10-27). npm says MIT; the repo has no LICENSE file. Its optional peer is fiber-js ~0.9.1, so 0.10.1 is outside the declared range | Not needed: the CKBolt and Fiberfly browser-node code already targets fiber-js 0.10.1 |
| Twine (t/10741, t/11143) | P2P CKB↔local currency desk with hold invoices (36 h hold); testnet beta. DAO proposal withdrawn 2026-11-26. No licence | Cash-out path to cite; do not copy code |
| Dular | Phone number → Fiber pubkey; M-Pesa deposits; testnet | Cash-out path to cite for African workers |
| "Receive CKB without a channel" (t/11375) | A JIT LSP opens a channel when a payment arrives. fnn PR #1766 is **open, not merged**, with 2 High findings in a security review. Works only through Fiber Studio 1.1.6 on testnet. Terms: 10 CKB open fee, ≥100 CKB payment, CKB only | Not usable from our own fnn v0.10.1. Roadmap only |
| Fiber Claim Cell (t/11254) | A DAO proposal under discussion: unclaimed payments wait in an L1 cell that the receiver claims with the preimage. Lock deployed on testnet; no audit | Roadmap only |
| Official hosted LSP (fnn v0.11.0-rc1) | Buffers payments for offline tenants for up to 7 days. Payers need the `TrampolineRouteHint` attribute (not in v0.10.1) | Roadmap only. The rules also say there is "no shared public LSP service for this hackathon" |
| Cellula Wallet (t/11089, t/11117) | Passkey wallet with Fiber on an LSP fork; testnet; DAO vote passed 2026-11-16 | A future worker wallet; cite only |
| USDI | Discontinued by its issuer (announced around 2026-06-24, confirmed on the forum t/10665, t/11164). Still whitelisted in fnn's mainnet config | Do not use. Price in CKB |
| RUSD (Stable++) | The only UDT whitelisted in fnn's testnet config. Faucet at testnet0815.stablepp.xyz. Not whitelisted on mainnet | Optional testnet stablecoin for a "price stability" demo. CKB is the default |

## Positioning

1. **Gap.** Nobody on CKB pays per unit of verified human work. The closest attempts either lacked a way to prove
   quality (Bees) or rely on human review and disputes (PactAgent, CKBoost). TaskFiber's answer is to pay by
   published rules from hidden gold items.
2. **Why Fiber.** Per-batch payouts of a few cents each only make sense when a transfer costs nearly nothing.
   Lightning analogues (Stakwork) show the model. Fiber adds CKB-native assets and an ecosystem without a labelling
   market.
3. **Not infrastructure.** TaskFiber is a two-sided product: requester and worker UIs. It uses its own fnn node and
   does not depend on any of the LSP or JIT projects above, which are still unreleased.
