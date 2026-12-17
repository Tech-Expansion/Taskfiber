# TaskFiber: market

Researched on 2026-11-30. Every figure has a source; all sources were accessed on 2026-11-30. The raw notes, with exact
quotes and the gaps we could not verify, are in [docs/research/market-notes.md](../docs/research/market-notes.md).

Labels:
- **estimate**: an analyst's forecast;
- **self-reported**: a company's own claim, not checked independently;
- **press**: a news report with no primary source found;
- **our arithmetic**: derived by us from the cited figures.

## Target users

| Who | What they need | Why TaskFiber |
| --- | --- | --- |
| **Requesters:** AI startups and research labs | Small, fast, verified batches of human judgement: pairwise preference data for RLHF and evaluation sets, classification, audits | Pay only for labels that passed hidden checks. Results come with agreement and confidence. Fund once, refund the rest. Fees on top of rewards: 12%, against 20–40% (MTurk) or 33–43% (Prolific). |
| **Workers:** people with a phone or laptop anywhere, especially where PayPal, bank transfers or gift-card payouts work badly | Small tasks, paid for every piece of verified work, with nothing lost to fees or minimums | Paid in about a second per batch of 20, into a Fiber node they control. No minimum, no weekly cycle, 0% fee. |

## The problem, with evidence

1. **Fixed fees make small payouts uneconomic.**
   - PayPal's US schedule of 4 Nov 2026: Checkout costs 3.49% + $0.49 per payment received, and the Payouts API
     costs $0.25 per payment
     ([PayPal fee PDF](https://www.paypalobjects.com/marketing/ua/pdf/US/us-merchant-fees-04-november-2026.pdf)).
   - On a $1 payout that is 52% or 25% (our arithmetic).
   - Platforms therefore batch payouts:
     - Clickworker: weekly, minimums of €10–€20
       ([Clickworker](https://support-workplace.clickworker.com/en/support/solutions/articles/80000672350));
     - Outlier (Scale AI): weekly, on Tuesdays ([Outlier FAQ](https://outlier.ai/faq));
     - Prolific: a £6/$6 minimum, PayPal only
       ([Prolific](https://participant-help.prolific.com/en/articles/445063-when-can-i-cash-out)).
2. **The payment rail decides who may work.**
   - MTurk paid most non-US, non-Indian workers in Amazon.com gift cards
     ([Posch et al.](https://ar5iv.labs.arxiv.org/html/1812.05948)). Workers in seven countries still described
     gift-card-only pay in 2024 ([Data Workers' Inquiry](https://data-workers.org/?p=508)).
   - Prolific is open to "most OECD countries"
     ([Prolific FAQ](https://www.prolific.com/participants-frequently-asked-questions)).
   - PayPal opened receiving in Nigeria only in January 2026, and only through a Paga wallet
     ([Techpoint Africa](https://techpoint.africa/news/paga-paypal-partner-in-nigeria/), press).
   - The World Bank calls payment access "a significant barrier for workers to start online work"
     ([World Bank 2023](https://thedocs.worldbank.org/en/doc/072814bbbb56aebd4db387154c3df3a5-0460012023/original/Working-Without-Boarders-Online-Gig-Work-OVERVIEW.pdf)).
3. **Workers lose access overnight.**
   - Remotasks shut down in Kenya, Nigeria and Pakistan in March 2024
     ([Rest of World](https://restofworld.org/2024/scale-ai-remotasks-banned-workers/)).
   - **Amazon Mechanical Turk closed permanently on 30 September 2026**
     ([mturk.com](https://www.mturk.com/pricing), [MTurk FAQ](https://www.mturk.com/help)). It once served "more than
     500,000 workers" ([PYMNTS](https://www.pymnts.com/amazon/2026/amazon-sunsets-crowd-sourced-work-platform-mturk/),
     press).
4. **Pay is low, so fees bite.** Half of online platform workers earn under US$2 an hour
   ([ILO 2021](https://www.ilo.org/global/about-the-ilo/newsroom/news/WCMS_771909/lang--en/index.htm)). A fixed fee of
   $0.25–$0.49 per payout is a large part of an hour's pay (our arithmetic).

## Market size

| Measure | Figure | Source |
| --- | --- | --- |
| Data collection and labeling market | USD 3.8 B (2024) → USD 17.1 B (2030), 28.4% a year | [Grand View Research](https://www.grandviewresearch.com/industry-analysis/data-collection-labeling-market), estimate. The closest to our scope: it includes the human work. |
| Data annotation tools (tools only, not the work) | USD 3.07 B (2026) → USD 12.42 B (2031) | [Mordor Intelligence](https://www.mordorintelligence.com/industry-reports/data-annotation-tools-market), estimate |
| Online gig workers worldwide | 154 M to 435 M, 4.4% to 12.5% of the labour force | [World Bank 2023](https://thedocs.worldbank.org/en/doc/072814bbbb56aebd4db387154c3df3a5-0460012023/original/Working-Without-Boarders-Online-Gig-Work-OVERVIEW.pdf), estimate |
| Demand signal: human data companies | Scale AI $870 M revenue in 2024; Surge AI over $1 B a year | [SiliconANGLE](https://siliconangle.com/2025/07/01/data-labeling-startup-surge-ai-seeking-1b-first-capital-raise-reports-say/), press |
| The task we run | InstructGPT's preference data was pairwise rankings by "about 40 contractors" | [Ouyang et al. 2022](https://arxiv.org/abs/2203.02155) |

No analyst figure exists for preference data alone.

## Competitors

| | Worker payout | Fees to requesters | Quality control | Notes |
| --- | --- | --- | --- | --- |
| **Amazon MTurk** | Gift cards for most non-US workers; US$ to US bank accounts in 25 countries from 2019 | 20%, plus 20% for tasks with 10+ assignments | Requester approves or rejects | **Closed 2026-09-30** |
| **Remotasks / Outlier (Scale AI)** | Weekly: PayPal, Airtm, ACH | Enterprise, not public | Platform reviewers | Left Kenya, Nigeria and Pakistan in 2024 |
| **Prolific** | PayPal only; £6/$6 minimum; once a day | 42.857% (corporate) or 33.3% (academic) on top | Researcher approval and attention checks | Most OECD countries only; "300,000+" participants (self-reported) |
| **Sapien** | SAPIEN token and USDC; staking required | Not published | Peer comparison | 2.27 M sign-ups (self-reported) |
| **Alaya AI** | In-app points, redeemed monthly for its AGT token | Not published | Gamified | "3.6 M+ users" (self-reported, sponsored review) |
| **Sahara AI** | SAHARA token | Not published | Level-gated, lock-ups | 200,000 active participants (self-reported) |
| **TaskFiber** | **Every passed batch, in about a second, over Fiber, into the worker's own node; no minimum, 0% fee** | **12% on top, only on labels actually paid; the rest refunded** | **Published rules: hidden gold, rolling accuracy, audits, tiebreaks; the requester cannot reject paid work** | Testnet today. Paid in CKB now; a stable asset on mainnet later |

The crypto competitors pay in their own volatile tokens, often behind staking or monthly redemption. None that we found
pays within seconds of a verified batch (our reading of their public pages).

## Why Fiber

- **The cost per payout drops to near zero.**
  - A payout to a worker over a direct channel cost 0 in routing fees in every testnet run (docs/TEST_REPORT.md).
  - Fiber's default routing fee is 0.1% when a payment hops through others
    ([Fiber RPC docs](https://github.com/nervosnetwork/fiber/blob/develop/crates/fiber-lib/src/rpc/README.md)).
  - This is what makes a payout per 20 items, rather than per week, sensible.
- **Speed is the product.** Measured on testnet:
  - 1.0–1.3 s from submit to the payment landing in the worker's browser node;
  - p50 137 ms for node-to-node payments in the prep-week spike.
- **Borderless by default.** A worker needs a browser, not a bank account, a PayPal account or a supported country.
- **Proof of payment built in.** The preimage of each payment is the worker's receipt, and the platform's proof that
  it paid before it released the result.
- **Escrow that can become trustless.** Hold invoices (tested in our spike S2) let a later version settle the
  requester's funds per tranche.

## Product-market fit hypothesis

AI teams that need **small, quick, verified** human-judgement datasets will pay a 12% fee, for three reasons:
- they pay only for checked labels;
- they get results within hours;
- they do not manage workers or approvals.

Meanwhile, workers outside the PayPal and OECD perimeter will choose a platform that **pays every 20 tasks within a
second, with no minimum**. Once MTurk has closed, both sides are looking for a new home.

How we will test it:

| Signal | Target for a pilot |
| --- | --- |
| Time from a worker's first visit to their first paid batch | Under 10 minutes |
| Workers who come back after their first payout | Over 40% within a week |
| Requesters who fund a second project | Over 50% |
| Share of labels rejected by requesters after release | Not applicable by design. We will track how many requesters ask for that option instead. |

## User acquisition

- **Requesters.**
  - Direct outreach to AI startups and university NLP and vision labs.
  - A free pilot: the 12% fee waived on the first 1,000 labels.
  - CSV and JSON in, CSV and JSON out.
  - Researchers who used MTurk, and need participants outside the OECD, are a natural first market.
- **Workers.**
  - **CKB community regions**, starting with Nigeria and Kenya. Twine (a person-to-person CKB desk, with test trades
    in NGN) and Dular (a phone-number wallet for M-Pesa markets) already serve them; both are on testnet
    ([Twine](https://talk.nervos.org/t/10741), [Dular](https://github.com/duongja/Dular)).
  - Dular's phase 2 plans "daily gig payouts" ([Nervos Talk](https://talk.nervos.org/t/10717)): a natural partner for
    cash-out to mobile money.
  - **Universities**: campus ambassadors paid in batches like any worker.
  - **Referrals**: a referrer is paid for each batch their referee passes.

## Business model, worked example

- **Requester fee:** 12% on top of worker rewards. Workers pay nothing.
- **What the requester pays:** reward plus fee on each label that was paid. The unspent budget is refunded.

A requester labels **1,000 images at 0.5 CKB per label**:

| Line | Amount |
| --- | --- |
| Labels: 1,000 × 1.4 labels per item (an estimate) × 0.5 CKB | 700 CKB |
| Gold overhead (about 10%) | 70 CKB |
| Worker rewards | 770 CKB |
| TaskFiber fee (12%) | 92.4 CKB |
| **Budget to fund** | **862.4 CKB** |

Compared on the same rewards:

| Platform | Fees |
| --- | --- |
| MTurk (with 10+ assignments, before it closed) | 308 CKB (40%) |
| Prolific (corporate rate) | 330 CKB (42.857%) |
| TaskFiber | 92.4 CKB |

A worker who labels 20 items at 0.5 CKB receives **10 CKB per batch, within seconds, with no fee and no minimum**. The
same payouts through the PayPal Payouts API would lose $0.25 each (the arithmetic depends on CKB's price, which moves).

Revenue grows with the labels paid. The cost to serve is the platform node's channel liquidity, plus on mainnet the
on-chain cost of opening a channel to each new worker. An LSP or channel-less receive would remove that cost (roadmap).
