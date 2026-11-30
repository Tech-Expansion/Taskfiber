# Market research notes (raw facts for MARKET.md)

Collected 2026-11-30. Every source below was accessed on 2026-11-30. Quotes are exact where shown in quotation marks.
Tags: **[self-reported]** = the company's own claim, not independently verified. **[press]** = secondary/press source,
no primary page found. **[derived]** = our own arithmetic on the cited figures. **not verified** = could not confirm.

---

## 0. Headline changes since the PRD was written

- **Amazon Mechanical Turk is closed.** "Amazon Mechanical Turk permanently closed on September 30, 2026." [mturk.com/pricing](https://www.mturk.com/pricing) (accessed 2026-11-30)
- Remotasks (Scale AI) cut off whole countries in March 2024 (Kenya, Nigeria, Pakistan). See section 1.2.
- PayPal began letting Nigerians receive payments in January 2026, but only through a Paga wallet link. See section 1.6.

---

## 1. Payout friction for crowd workers

### 1.1 Amazon Mechanical Turk (MTurk)

- Requester fees (page still online, with the closure banner): "20% fee on the reward and bonus amount (if any) you pay Workers." [requester.mturk.com/pricing](https://requester.mturk.com/pricing) (accessed 2026-11-30)
- "Tasks with 10 or more assignments will be charged an additional 20% fee on the reward you pay Workers." [requester.mturk.com/pricing](https://requester.mturk.com/pricing) (accessed 2026-11-30)
- "The minimum fee is $0.01 per assignment or bonus payment." Masters Qualification: "5% of the reward you pay Workers." [requester.mturk.com/pricing](https://requester.mturk.com/pricing) (accessed 2026-11-30)
- History of the fee: "Currently, Amazon charges a 10% commission ... In one month, this will increase to at least 20%." "HITs requiring 10 or more assignments will incur an additional 20% commission above the base commission", making "the new commission ... 40%", "taking effect on July 22, 2015" (post dated 2015-06-23). [SPSP blog](https://spsp.org/news-center/character-context-blog/mechanical-turk-quadruples-survey-fees-mturkgate-ensues) (accessed 2026-11-30)
- Non-US worker payment: before 2019 workers outside the USA and India "were paid in Amazon.com gift cards"; "In 2019, MTurk enabled payments in US$ for workers in 25 countries outside the U.S." (the paper's footnote ties this to owning a U.S. bank account). Posch et al., "Characterizing the Global Crowd Workforce" (arXiv 1812.05948). [ar5iv](https://ar5iv.labs.arxiv.org/html/1812.05948) (accessed 2026-11-30)
- 2024 worker inquiry: workers in Pakistan, Colombia, the Philippines, Venezuela, Brazil, India and Kenya were paid with gift cards "deposited into their Amazon.com balance as their sole method of payment", and had to "transform their earnings into actual money at the expense of losing a significant percentage of their wages" (7 interviews, Apr–May 2024; author Alexis Chávez). [Data Workers' Inquiry](https://data-workers.org/?p=508) (accessed 2026-11-30)
- Closure timeline (official FAQ): "HIT submission closed on September 30, 2026." "Requesters can award bonuses until October 30, 2026." Workers: "You have until November 30, 2026 to verify your payment preferences within the MTurk Worker Portal." Requesters: "Your balance will be fully refunded by November 30, 2026." "Your transaction history will remain available until January 28, 2027." The closure also removes the MTurk worker type from SageMaker Ground Truth and Amazon Augmented AI. [mturk.com/help](https://www.mturk.com/help) (accessed 2026-11-30)
- Amazon's notice (posted 2026-08-25): "Following an assessment, we've made the decision to close AWS Mechanical Turk, effective September 30, 2026." No reason given beyond periodic review. MTurk "once served more than 500,000 workers" **[press]**. [PYMNTS, 2026-08-26](https://www.pymnts.com/amazon/2026/amazon-sunsets-crowd-sourced-work-platform-mturk/) (accessed 2026-11-30)

### 1.2 Remotasks / Outlier (Scale AI)

- Payout to Airtm: "You will automatically receive your Remotasks balance in your Airtm account every week between Tuesday and Thursday." Airtm then matches the worker with a peer who sends a local bank transfer. (Airtm help page, not Remotasks.) [Airtm help](https://airtm.freshdesk.com/en/support/solutions/articles/47001229358-how-to-withdraw-from-remotasks-to-your-bank-account) (accessed 2026-11-30)
- Kenyan press (paraphrase): users are paid in US dollars through online payment platforms such as PayPal; the shutdown email said "You will receive payments associated with your work completed via the payment account set up on your profile." **[press]**. [Citizen Digital, 2024-03-13](https://citizen.digital/tech/users-unable-to-access-popular-online-gig-site-remotasks-amid-reports-of-kenya-closure-n338360) (accessed 2026-11-30)
- Remotasks minimum payout: **not verified**. Third-party blogs disagree ($1, $5, $10, or "no minimum"); no official Remotasks page could be fetched (remotasks.com returned 403).
- Country exits (2024): Remotasks shut down in Kenya, Nigeria and Pakistan and halted sign-ups in Thailand, Vietnam and Poland. Scale: "due to enhanced security protocols, Remotasks was recently discontinued in some other locations"; "contractors in Kenya did not receive the notice due to operational errors." Scale said Remotasks "remains fully available to existing contractors in Poland, India, Thailand, and Vietnam." A Nigerian translator reported "less than a dollar" for five projects totalling 20+ hours. [Rest of World, 2024-03-28](https://restofworld.org/2024/scale-ai-remotasks-banned-workers/) (accessed 2026-11-30)
- Email to Kenyan users: "We are discontinuing operations in your current location effective March 8, 2024." [Citizen Digital, 2024-03-13](https://citizen.digital/tech/users-unable-to-access-popular-online-gig-site-remotasks-amid-reports-of-kenya-closure-n338360) (accessed 2026-11-30)
- Current status (2026): no report of a full shutdown found; availability varies by country. **not verified** from an official source.
- Outlier (Scale's generative-AI work platform): "We offer payment via PayPal, Airtm, or ACH bank transfer." "Payments are processed weekly on Tuesdays" (covering Tuesday–Monday UTC). Minimum and fees not stated. [outlier.ai/faq](https://outlier.ai/faq) (accessed 2026-11-30)

### 1.3 Prolific

- Requester (researcher) fee, added on top of rewards: corporate "42.857% of participant rewards"; academia and non-profits "33.3̅% of participant rewards". Example: $70.00 of rewards costs $100 (corporate). "VAT is charged on platform fees only." Minimum participant pay: recommended "£9.00 / $12.00 per hour", absolute minimum "£6.00 / $8.00 per hour". Page updated 2026-10-09. [Prolific researcher help](https://researcher-help.prolific.com/en/articles/445239-what-is-your-pricing) (accessed 2026-11-30)
- Worker cash-out: "payments can only be transferred through PayPal, unless we've explicitly told you otherwise." "Hyperwallet processes cashouts automatically." "We don't charge fees for cashing out" (PayPal may charge for currency conversion). Updated 2026-08-20. [Prolific participant help](https://participant-help.prolific.com/en/articles/445067-cashing-out-with-paypal-faq-and-troubleshootin) (accessed 2026-11-30)
- Minimum and frequency: cash out once you "reach £6/$6 or more"; "you can cash out once a day (resetting at midnight UTC)"; a "72-hour cool-off period between cash outs" for new accounts (fewer than four cash-outs) or a changed PayPal address. Updated 2025-10-16. [Prolific participant help](https://participant-help.prolific.com/en/articles/445063-when-can-i-cash-out) (accessed 2026-11-30)
- Eligibility: "Prolific is available for participants from most OECD countries, except Turkey, Lithuania, Colombia, and Costa Rica." New registrations go through a waitlist. **[derived]** Non-OECD worker markets (e.g. Nigeria, Kenya, Vietnam, Philippines) are not covered by this wording; full country list not fetched. [Prolific participant FAQ](https://www.prolific.com/participants-frequently-asked-questions) (accessed 2026-11-30)

### 1.4 Clickworker (and Toloka)

- Clickworker minimums: PayPal €10; Payoneer €20 or $20; SEPA €10 (EU only); ACH $10 (USA only); direct bank transfer €20 (a few non-EU countries). Weekly bill run "Wednesday to Friday"; balances below the minimum roll over; SEPA/ACH take 3–5 business days, direct bank 5–7. "Not all payment methods are available for all Clickworkers." [Clickworker support](https://support-workplace.clickworker.com/en/support/solutions/articles/80000672350) (accessed 2026-11-30)
- Toloka: its tasker payment docs URL (join.toloka.ai/docs/web/pay/about) now redirects (301) to a Mindrift help center (general-mindrift.zendesk.com). Third-party sites say Toloka's contributor base moved to Mindrift (built by Toloka) in 2026; **not verified** from an official Toloka announcement. Current Toloka minimums: **not verified**.

### 1.5 PayPal fees on small payments (US schedule)

- US merchant fees, "Last Updated: November 4, 2026": "PayPal Checkout 3,49 % + fixed fee"; "Send/Receive Money for Goods and Services 2,99 %"; fixed fee for US dollar commercial transactions "0.49 USD"; receiving international commercial transactions adds "1.50%". [PayPal US merchant fees PDF](https://www.paypalobjects.com/marketing/ua/pdf/US/us-merchant-fees-04-november-2026.pdf) (accessed 2026-11-30)
- PayPal Payouts (mass pay), same PDF: US "2 % of total transaction amount (not to exceed the maximum fee cap)", US cap 1.00 USD; US via Payouts API flat 0.25 USD; international 2% with a 20.00 USD cap. Currency conversion spread when Payouts recipients receive a different currency: "4.00%"; all other transactions "3.00%". Hyperwallet: domestic bank transfer 0.95 USD, international bank transfer 4.95 USD per transaction. [PayPal US merchant fees PDF](https://www.paypalobjects.com/marketing/ua/pdf/US/us-merchant-fees-04-november-2026.pdf) (accessed 2026-11-30)
- **[derived]** On a $1.00 goods/services payment received through PayPal Checkout: $0.0349 + $0.49 = $0.52 (52%). A $1.00 Payouts API payment costs the sender $0.25 (25%). A $0.50 payment loses about 98% to the fixed fee alone.
- Consumer international personal transfers: 5% of the amount, min 0.99 USD, max 4.99 USD (from search-result snippets of paypal.com consumer fees; the page itself returned 403). **not verified** by direct fetch. [PayPal consumer fees](https://www.paypal.com/us/digital-wallet/paypal-consumer-fees) (accessed 2026-11-30)

### 1.6 PayPal in Nigeria (receiving)

- 2026-01-27: Nigerians can link PayPal to Paga wallets and "receive international payments via PayPal and withdraw those funds locally in naira through Paga." PayPal had restricted Nigerians in "the early 2000s" to sending only, citing "an increase in fraudulent activity". Caveat: "While PayPal has not fully opened its platform to Nigeria" access is through the local wallet. Fees not stated **[press]**. [Techpoint Africa](https://techpoint.africa/news/paga-paypal-partner-in-nigeria/) (accessed 2026-11-30)
- Other coverage of the same launch: [TechCabal, 2026-01-27](https://techcabal.com/2026/01/27/paypal-returns-to-nigeria-after-two-decades-this-time-through-paga/) (403 on fetch; headline only) (accessed 2026-11-30)
- World Bank (2023): "PayPal is not available in all countries, and Jolancer in Nigeria (where prior to 2014 PayPal was not available) tried to overcome this constraint by providing bank transfers". See section 2.3.

---

## 2. Market size and demand

### 2.1 Data labelling / annotation market (analyst estimates; definitions differ)

- Grand View Research, data collection and labeling market: "valued at USD 3.8 billion in 2024", "projected to grow from USD 6.3 billion in 2026 to USD 17.1 billion by 2030", "at a CAGR of 28.4% from 2025 to 2030". Covers both collection and labeling ("gathering and tagging"). Estimate. [Grand View Research](https://www.grandviewresearch.com/industry-analysis/data-collection-labeling-market) (accessed 2026-11-30)
- Mordor Intelligence, data annotation **tools** market: USD 2.32 billion (2025), USD 3.07 billion (2026), "forecast to reach USD 12.42 billion by 2031 at 32.27% CAGR over 2026-2031". Excludes "Stand-alone human-in-the-loop labeling services". Estimate. [Mordor Intelligence](https://www.mordorintelligence.com/industry-reports/data-annotation-tools-market) (accessed 2026-11-30)
- Fortune Business Insights, data annotation **tool** market: "valued at USD 1.69 billion in 2025", "projected to grow from USD 2.14 billion in 2026 to USD 14.26 billion by 2034", "CAGR of 26.76%". Updated 2026-11-09. Estimate. [Fortune Business Insights](https://www.fortunebusinessinsights.com/data-annotation-tool-market-105922) (accessed 2026-11-30)
- MarketsandMarkets, "Data Annotation and Labeling Market": "projected to reach USD 3.6 billion by 2027" "at a CAGR of 33.2%". Older report; base year not shown. Estimate. [MarketsandMarkets](https://www.marketsandmarkets.com/Market-Reports/data-annotation-tools-market-84495795.html) (accessed 2026-11-30)
- Note: tool-only estimates (Mordor, Fortune) exclude the human labour that TaskFiber sells; Grand View's collection-and-labeling figure is closest to our scope.

### 2.2 RLHF / human-feedback demand signals

- InstructGPT (Ouyang et al., OpenAI, arXiv 2203.02155, 2022-03-04): "We then collect a dataset of rankings of model outputs"; labelers "indicate which output they prefer for a given input"; "we hired a team of about 40 contractors on Upwork and through ScaleAI"; "outputs from the 1.3B parameter InstructGPT model are preferred to outputs from the 175B GPT-3". This is the pairwise-preference task type TaskFiber runs. [arXiv](https://arxiv.org/abs/2203.02155), [ar5iv full text](https://ar5iv.labs.arxiv.org/html/2203.02155) (accessed 2026-11-30)
- Scale AI: Meta investment "values the startup at $29 billion" (company-confirmed); "$14.3 billion" for "49%" reported, not confirmed **[press]**. [TechCrunch, 2025-06-13](https://techcrunch.com/2025/06/13/scale-ai-confirms-significant-investment-from-meta-says-ceo-alexandr-wang-is-leaving/) (accessed 2026-11-30)
- Scale AI "generated $870 million in sales last year" (i.e. 2024); Surge AI "has already grown its annual revenue to more than $1 billion" and is betting on "the rise of reinforcement learning techniques" **[press]** (based on Reuters reporting; not company-confirmed). [SiliconANGLE, 2025-07-01](https://siliconangle.com/2025/07/01/data-labeling-startup-surge-ai-seeking-1b-first-capital-raise-reports-say/) (accessed 2026-11-30)
- Prolific markets itself to AI teams: "100% human data in minutes" **[self-reported]**. [Prolific participant pool](https://www.prolific.com/participant-pool) (accessed 2026-11-30)

### 2.3 Crowd / online gig workforce

- World Bank, "Working Without Borders" (2023): "we estimate that the number of global online gig workers ranges from 154 million to 435 million"; "the share of online gig workers in the global labor force ranges from 4.4 to 12.5 percent". Estimate (154M = web-scraping lower bound, "may be an underestimate"; 435M = survey upper bound incl. secondary/marginal workers). [World Bank report PDF](https://thedocs.worldbank.org/en/doc/072814bbbb56aebd4db387154c3df3a5-0460012023/original/Working-Without-Boarders-Online-Gig-Work-OVERVIEW.pdf) (accessed 2026-11-30)
- Same report, section 7.6.2 "Increase access to payment options": "Access to safe and reliable means of payments has been a constraint in several countries." "Direct bank-to-bank transfers are often limited by high costs as well as by international antiterrorism and money-laundering regulations." "to receive payments through PayPal, workers must have an active bank account." On M-Pesa markets, paying workers needs an intermediary to receive PayPal and pay out by mobile money: "This is a significant barrier for workers to start online work." [World Bank report PDF](https://thedocs.worldbank.org/en/doc/072814bbbb56aebd4db387154c3df3a5-0460012023/original/Working-Without-Boarders-Online-Gig-Work-OVERVIEW.pdf) (accessed 2026-11-30)
- Same report: "Limited access to viable means to make and receive online payments internationally prohibits some workers from accessing global platforms." [World Bank report PDF](https://thedocs.worldbank.org/en/doc/072814bbbb56aebd4db387154c3df3a5-0460012023/original/Working-Without-Boarders-Online-Gig-Work-OVERVIEW.pdf) (accessed 2026-11-30)
- World Bank press release (2023-09-07): online gig work is "up to 12 percent of the global labor market"; job postings in Sub-Saharan Africa up 130 percent on the largest platform; women earn "just 68 percent of men's wages on one major online platform reviewed". [World Bank press release](https://www.worldbank.org/en/news/press-release/2023/09/07/demand-for-online-gig-work-rapidly-rising-in-developing-countries.print) (accessed 2026-11-30)
- ILO, World Employment and Social Outlook 2021 (2021-02-23): "Digital labour platforms have increased five-fold worldwide in the last decade." "Half of online platform workers earn less than US$2 per hour." Work is "outsourced by businesses in the global North, and performed by workers in the global South". Based on "surveys and interviews with some 12,000 workers and representatives of 85 businesses". [ILO news release](https://www.ilo.org/global/about-the-ilo/newsroom/news/WCMS_771909/lang--en/index.htm) (accessed 2026-11-30)

---

## 3. Competitors

| | What it does | Worker payout (method, frequency, minimum) | Fees | Crypto/token | Notable numbers |
| --- | --- | --- | --- | --- | --- |
| **MTurk** | Microtask marketplace (HITs). **Closed 2026-09-30** | Non-US workers historically Amazon.com gift cards; US$ to U.S. bank accounts for 25 countries from 2019 (paper) | 20% + 20% for 10+ assignments; min $0.01; Masters +5% | None | "more than 500,000 workers" at peak **[press]** |
| **Remotasks / Outlier (Scale AI)** | Gig data annotation for Scale's customers; Outlier for gen-AI tasks | Weekly; PayPal, Airtm (Tue–Thu), ACH on Outlier (Tuesdays); minimum **not verified** | Requester pricing not public (enterprise) | None | Survey of "more than 5,000 Remotasks workers", ~75% satisfaction 4–5/5 **[self-reported]** |
| **Prolific** | Research participants and human data for AI | PayPal only (via Hyperwallet), £6/$6 minimum, once per day | 42.857% corporate / 33.3% academic on top of rewards | None | "300,000+" participants, "over 38 countries", "over 80 languages" **[self-reported]**; FAQ says "200k+" **[self-reported]** |
| **Sapien** | "Decentralized data foundry" for enterprise AI training data | "$SAPIEN and $USDC based on task complexity, performance relative to peers" and stake duration; frequency/minimum **not verified** | Requester fees **not verified** | SAPIEN (ERC-20, 1B max supply); contributors stake ("lock tokens before completing tasks") | "Cumulative user signups 2,267,154", "Tags completed to date 196,241,418", "29+ enterprise engagements" (as at 2025-11-06) **[self-reported]** |
| **Alaya AI** | Web3 data-labelling/collection app with gamified tasks | In-app AIA points; monthly redemption into a fixed AGT pool, "at least 3,000 AIA", paid to BNB Smart Chain wallets **[press]** | **not verified** | AGT (BNB Chain, 5B max); staking to access tasks | "3.6 M+ users" (unsourced, sponsored review) **[self-reported/unverified]** |
| **Sahara AI (Data Services Platform)** | Decentralised data collection/labelling for AI | "Rewards are distributed automatically in $SAHARA tokens for approved contributions"; frequency/minimum **not verified** | **not verified** | SAHARA token; some tasks need a temporary SAHARA lock-up; level-gated | "3.8 million whitelist signups", "200,000 active participants", "over 8 million" datapoints, 92–95% accuracy **[self-reported]** |

Sources per row:

- MTurk: [requester.mturk.com/pricing](https://requester.mturk.com/pricing), [mturk.com/help](https://www.mturk.com/help), [ar5iv 1812.05948](https://ar5iv.labs.arxiv.org/html/1812.05948), [PYMNTS](https://www.pymnts.com/amazon/2026/amazon-sunsets-crowd-sourced-work-platform-mturk/) (accessed 2026-11-30)
- Remotasks/Outlier: [Airtm help](https://airtm.freshdesk.com/en/support/solutions/articles/47001229358-how-to-withdraw-from-remotasks-to-your-bank-account), [outlier.ai/faq](https://outlier.ai/faq), [Scale blog "Scale and Remotasks: An Overview", 2023-09-07](https://scale.com/blog/remotasks-overview) (Remotasks is "our global platform designed for flexible, gig-based data annotation work"), [Rest of World](https://restofworld.org/2024/scale-ai-remotasks-banned-workers/) (accessed 2026-11-30)
- Prolific: [pricing](https://researcher-help.prolific.com/en/articles/445239-what-is-your-pricing), [cash-out](https://participant-help.prolific.com/en/articles/445063-when-can-i-cash-out), [participant pool](https://www.prolific.com/participant-pool), [FAQ](https://www.prolific.com/participants-frequently-asked-questions) (accessed 2026-11-30)
- Sapien: [Binance Research project page, report dated 2025-11-11](https://www.binance.com/research/projects/sapien) **[press/aggregator quoting project data]**, [Sapien docs: tokenomics](https://docs.sapien.io/reference/tokenomics) ("fixed maximum supply of 1,000,000,000 tokens"; contributors lock "a portion" of SAPIEN before complex tasks) (accessed 2026-11-30). sapien.io returned 403.
- Alaya AI: [Alaya docs](https://alaya-ai.gitbook.io) ("an open, composable Web3 AI data infrastructure network"), [Alaya docs: $AGT](https://alaya-ai.gitbook.io/alaya-ai/user-manual/usdagt-token.md) ("$AGT is rewarded for training task completion, milestone achievements and event participation"; "maximum circulation of 5 billion"), [Phemex Academy, updated 2026-10-18](https://phemex.com/academy/what-is-alaya-governance-token-agt) **[press]**, [Techpoint Africa review, 2025-08-12](https://techpoint.africa/guide/alaya-ai-review/) (marked partner content; author earned "the equivalent of a few dollars" over ~20–30 tasks) (accessed 2026-11-30)
- Sahara AI: [Sahara blog "Data Services Platform is Now Open to Everyone"](https://saharaai.com/blog/data-services) (header date 2025-07-22; "More than $450,000 USD worth of $SAHARA and partner rewards are available from day one"; "anyone, anywhere in the world can now contribute") (accessed 2026-11-30)

Common pattern across the crypto competitors **[derived]**: pay in their own volatile token (often with staking or lock-ups to access tasks), points converted later, no stated per-batch settlement time. None found that pays in a stable unit within seconds of a verified batch.

---

## 4. Why instant, borderless micropayments matter (evidence only)

- Fixed per-payment fees make sub-dollar payouts uneconomic on PayPal: $0.49 fixed + 3.49% (Checkout) or $0.25 per Payouts API payment (section 1.5) **[derived]**.
- Platforms batch to weekly cycles and minimums to amortise those costs: Clickworker weekly with €10–€20 minimums; Remotasks weekly via Airtm; Outlier weekly on Tuesdays; Prolific £6/$6 minimum (sections 1.2–1.4).
- Payment rails decide who can work at all: MTurk gift cards outside the US/India (section 1.1); Prolific limited to most OECD countries (1.3); PayPal unavailable for receiving in Nigeria until 2026 and still only via Paga (1.6); World Bank calls payment access "a significant barrier" (2.3).
- Platform-side country cut-offs strand workers: Remotasks March 2024 (1.2); MTurk closure 2026 (1.1).
- ILO: half of online platform workers earn under US$2/hour (2.3), so a fixed $0.25–$0.49 fee per payout is a large share of an hour's pay **[derived]**.

---

## 5. CKB / Fiber ecosystem

### 5.1 Twine

- "Twine is a non-custodial peer-to-peer desk" for trading CKB against local money ("Dollars, Naira, or Pesos"); "Your CKB locks on Fiber in a conditional hold invoice until they pay you." "Fiat is still off the protocol." "This is currently a testnet proof-of-concept." Test trades used USD and NGN. Author: ebubedev; first post 2026-09-23, latest update 2026-11-13. No user numbers. [Nervos Talk t/10741](https://talk.nervos.org/t/10741) (accessed 2026-11-30)
- Tester call (2026-11-07, update 2026-11-14): "a non-custodial desk for buying and selling CKB with local money"; "an early testnet build"; "Use testnet CKB only"; desktop and Android builds; works with Fiber Studio and Cellula Wallet. [Nervos Talk t/11143](https://talk.nervos.org/t/11143) (accessed 2026-11-30)
- GitHub: "Coordinator for Twine, a non-custodial peer-to-peer market for Nervos CKB. Orders run over Nostr. CKB locks in Fiber hold invoices on each trader's own node." No licence detected; last push 2026-11-30. [github.com/chukwuma619/twine](https://github.com/chukwuma619/twine) (accessed 2026-11-30)
- So Twine is a P2P fiat↔CKB desk (off-ramp by trading with a peer), not a licensed ramp. Its DAO funding proposal status: **not verified**.

### 5.2 Dular

- "Dular is a browser self-custody stablecoin wallet for mobile money markets": phone-number onboarding (OTP), phone-to-Fiber identity lookup, M-Pesa Daraja STK Push deposits into testnet RUSD over Fiber; cash-out "disabled until B2C credentials are available"; "Testnet RUSD is a capped pilot asset and must not be presented as production-money redemption." README says MIT. [github.com/duongja/Dular](https://github.com/duongja/Dular) (accessed 2026-11-30)
- Spark grant thread: target users are mobile-money users in Kenya (pilot recruiting also mentioned Ghana); $2,000 grant approved 2026-05-20, paid in CKB. [Nervos Talk t/10212](https://talk.nervos.org/t/10212) (accessed 2026-11-30)
- Founder post (2026-09-16): "Dular Phase 1 is complete"; pilot of 30 users, 23 feedback responses, reliability rated 3.39/5, 19 of 23 would use it again **[self-reported]**. Phase 2 plans "Daily gig payouts" and a small custodial float "parked with our always-on operator" for offline receivers. [Nervos Talk t/10717](https://talk.nervos.org/t/10717) (accessed 2026-11-30)

### 5.3 Fiber Network status and fees

- First mainnet contract deployment: v0.4.0, published 2025-02-28 (GitHub API): "First-time deployment of fiber contract on the mainnet, and set up two bootnodes." "We strongly recommend users to start with small amounts when interacting with the new deployment." Audit then "currently undergoing". [GitHub release v0.4.0](https://github.com/nervosnetwork/fiber/releases/tag/v0.4.0) (accessed 2026-11-30)
- Latest releases: v0.10.1 (stable, 2026-11-13); v0.11.0-rc1 (pre-release, 2026-11-27): "Do not use it on mainnet or with funds you are not prepared to lose." [GitHub releases](https://github.com/nervosnetwork/fiber/releases) (accessed 2026-11-30)
- README: "The implementation is still a work-in-progress and will have iterations even after mainnet, please use it with caution". Claimed features: "Extremely low-cost micropayments, e.g. 0.0001 cent payment with 0.00000001 cent fee"; "Low latency, e.g. 0.0001 cent payment in your p2p connection latency, e.g. 20ms" **[self-reported]**. [Fiber README](https://github.com/nervosnetwork/fiber) (accessed 2026-11-30)
- Default routing fee: `tlc_fee_proportional_millionths` "default is 1000 which means 0.1%", set per channel and changeable with `update_channel`. Sender cap: `max_fee_rate` "default is 5 (0.5%)". [Fiber RPC README](https://github.com/nervosnetwork/fiber/blob/develop/crates/fiber-lib/src/rpc/README.md) (accessed 2026-11-30)
- Mainnet public nodes: two (`fiber-mainnet-public-ca`, `fiber-mainnet-public-tokyo`); "The public nodes' CKB addresses do not hold any USDI yet, so UDT channels cannot be created at this time." Mainnet default config whitelists only USDI as a UDT. [network-nodes.md](https://github.com/nervosnetwork/fiber/blob/develop/docs/network-nodes.md), [config/mainnet/config.yml](https://github.com/nervosnetwork/fiber/blob/develop/config/mainnet/config.yml) (accessed 2026-11-30)
- Core team outlook (2026-01-09): "Fiber today is not just protocol-complete, but increasingly network-tested"; "Liquidity is a core challenge for both Lightning and Fiber." [Nervos Talk t/9827](https://talk.nervos.org/t/fiber-protocol-complete-network-tested-development-status-challenges-and-2026-outlook/9827) (accessed 2026-11-30)
- fiber.world: "split second payment confirmation experience" and "lowers transaction fees, making micropayments feasible" **[self-reported]**; its network stats showed "-" (no figures). [fiber.world](https://www.fiber.world/) (accessed 2026-11-30)

---

## Gaps

1. Remotasks minimum payout and current country list: no official page reachable (403); blogs conflict. Not verified.
2. PayPal consumer international-transfer fee (5%, $0.99–$4.99) seen only in search snippets; paypal.com pages return 403.
3. PayPal–Paga: no PayPal or Paga primary press release fetched; fees for Nigerian receivers not found.
4. MTurk current non-US payout options before closure: no official 2026 country list; only a paper (2019 change) and a 2024 worker inquiry.
5. Toloka: tasker docs now redirect to Mindrift; migration and current minimums not verified.
6. Sapien, Alaya AI and Sahara AI: requester pricing, payout frequency and minimums not published; most numbers are self-reported or from exchange research/crypto press. sapien.io and aialaya.io gave no usable content.
7. Scale AI and Surge AI revenues are press-reported (Reuters-based), not company-confirmed.
8. No analyst estimate found specifically for the RLHF/preference-data segment; market reports mix tools and services with different scopes.
9. Fiber mainnet size (nodes, channels, capacity) not measured; no nervos.org page on Fiber mainnet found (nervos.org/fiber returned 404). The mainnet-launch blog post was not found; GitHub release v0.4.0 used instead.
10. Twine's DAO proposal status (reported elsewhere as withdrawn) not verified on Nervos Talk.
11. ILO post-2021 platform-worker estimates not checked; the World Bank 154M–435M range has been criticised (Casilli, Le Monde, 2023-09-15) but the critique was not read.
