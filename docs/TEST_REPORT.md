# Test report

Runs from 2026-11-30 to 2026-12-16. Everything below ran on **CKB testnet with real Fiber payments**. The first runs
used the local stack:
- the TaskFiber app as a production build (`next build`, standalone server);
- the platform, worker and requester fnn v0.10.1 nodes (the spike nodes);
- the system Chrome for browser runs.

On 2026-12-01 the same flows ran against the hosted deployment on vps229 (see "Hosted runs" below).

## Automated tests

| Suite | Command | Result |
| --- | --- | --- |
| Unit and service tests (domain rules, every branch of the state machines, full flows on a fake node) | `npm test` | **64 passed** |
| Testnet integration test (server-level; real fnn nodes) | `npm run test:testnet` | **Passed**: funding 3.4496 CKB settled in 261 ms; batch payout 2 CKB paid 1.27 s after submit; refund 1.2096 CKB; results released only after the payout |
| Typecheck, vendor check | `npm run check` | Passing |

## End-to-end runs on testnet

| # | Run | Result |
| --- | --- | --- |
| 1 | Seed + simulator, pairwise project (`scripts/seed.ts`, `scripts/simulate-workers.ts`) | Funded 60.368 CKB over Fiber. The random clicker was **blocked in its first batch** (accuracy 75%, flagged too_fast). Three careful bots were each paid 10 CKB. |
| 2 | Seed + simulator, image project, two rounds | Funded 77.616 CKB. The clicker got lucky in round 1 (both checks right, a 1-in-9 chance) and was paid. It was **blocked in round 2** (79%). Its random first labels were caught by second labels: many "2/3 tiebreak" items and one needs-review item. |
| 3 | Real browser, worker (`scripts/e2e/browser-worker-flow.mjs`) | Node online 3.9 s → qualified 18.5 s → payout channel ready 120.5 s (grant confirmed in 30 s, then channel opened by the platform and accepted by the browser node) → batch paid into the browser node, shown 8.1 s after submit (before the latency fix; 1.0 s after it, see full demo runs). |
| 4 | Real browser, requester (`scripts/e2e/browser-requester-flow.mjs`) | Node online 13 s → funded from the browser node at 107 s (grant 199 CKB, channel, payment) → closed, refund paid to the browser node 5.5 s later. |
| 8 | Real browser, worker with cash-out (`browser-worker-flow.mjs --cashout <address>`) | Qualified, channel ready at 123.5 s, batch paid 1.3 s after submit. Then "Close channel & send to address": the target address went from 70.99999702 to 180.99999174 CKB on chain, +109.99999472 CKB. That is the worker's whole share (its 100 CKB reserve plus 10 CKB earned), less a 0.00000528 CKB fee. |
| 5–7 | Full demo flow, three times (`scripts/e2e/full-demo.mjs`): requester funds from a browser node; a worker in a second browser qualifies, gets the channel, labels a batch and is paid; bots work the project; released results downloaded as CSV; project closed and refunded | **3 of 3 passed** (below) |

### Full demo runs

Three consecutive runs of `scripts/e2e/full-demo.mjs` against the production build, 2026-11-30, 16:05–16:28 UTC. Each
run used a new requester and a new worker, each with a new browser Fiber node, and a new project. Times are seconds
from the start of the run.

| Run | Sample | Requester funded from browser node | Worker qualified | Worker's channel ready | Worker paid (after submit) | Bots: random clicker | Released results (CSV) | Refund paid | Page errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | images, 0.2 CKB/label | 110.0 | 130.9 | 208.7 | 214.4 (1.0 s, worker page's timer) | blocked in batch 1 (75%) | 89 rows | 245.9 | none |
| 2 | pairwise | 114.0 | 135.3 | 204.0 | 209.7 (1.3 s) | blocked | 70 rows | 236.5 | none |
| 3 | images | 102.3 | 123.4 | 240.4 | 246.2 (1.3 s) | blocked | 68 rows | 279.9 | none |

Every step passed, three times in a row, with no manual fix in between. The slow steps are on-chain:
- the requester's grant and channel take about 100 s;
- the worker's grant and channel take 70–117 s.

Everything that happens over Fiber is fast: a payout lands 1.0–1.3 s after submit, and a refund 6–7 s after closing,
most of that waiting for the closing round to finish.

### Hosted runs (vps229, behind Cloudflare)

2026-12-01, 14:30–14:40 UTC, against https://taskfiber.texlabs.org. The browser nodes dialled the platform node at
`/dns4/taskfiber-node.texlabs.org/tcp/443/wss/p2p/…`, through Cloudflare Tunnel. The local resolver still cached the
new hostnames as missing, so Chrome was given `--host-resolver-rules` mapping them to the zone's Cloudflare IPs (from
1.1.1.1). Every request still went through Cloudflare's edge and the tunnel.

| Run | Result |
| --- | --- |
| Seed and simulator on the server (`tools` container, `demo-fnn` as the demo requester's and bots' node) | Both sample projects funded over Fiber (60.368 and 77.616 CKB). Six 10 CKB payouts to careful bots. The random clicker was blocked in both projects (checks 1/2, accuracy 75%, flagged too_fast). |
| Requester, real browser (`browser-requester-flow.mjs`) | Node online 11 s after the page opened → funded from the browser node at 157 s (grant from the server's grant wallet, channel, payment: 24.1472 CKB) → closed, refund of 24.1472 CKB paid 4.8 s later. |
| Worker, real browser (`browser-worker-flow.mjs`, gold answers from GOLD_JSON) | Node online 14.5 s → qualified 30 s → payout channel ready 121 s → batch paid into the browser node 1.8 s after submit (the worker page said "Paid · 1.5 s after you submitted"). |
| Public pages | `/`, `/work`, `/requester` answer 200 with COOP/COEP/CORP; the node hostname answers a WebSocket upgrade with 101. `/api/stats` after these runs: 7 payouts, 70 CKB paid, 140 labels paid, 2 workers blocked, median payout 1.9 s. |
| Demo login | **Bug found and fixed:** it redirected to `https://0.0.0.0:3200/requester` (an absolute URL from `req.url`, which is the container's address behind the tunnel). It now sends a relative `Location`. |
| Shared demo requester | **Gap found and fixed:** every judge shares the demo requester, and any of them could have closed its projects for all the others. Its session is now read-only: the server refuses every write except starting a new account or signing out (403 `demo_read_only`), and its pages hide close, top-up, review and node setup. |

### After the restyle (2026-12-02)

The UI was restyled to the team's "modern-landing-page" template, with its Spline 3D scene in a credentialless iframe
behind every page. The same flows ran again on the local production build, with the scene loading in the browser:

| Run | Result |
| --- | --- |
| Scene check (`scripts/e2e/scene-check.mjs`) | 14 of 14: pages stay cross-origin isolated with the scene; one credentialless iframe with `pointer-events: none` and `tabIndex -1`; still one after client-side navigation from `/` to `/work`; none with reduced motion; no sideways scroll at 390 px on `/`, `/work`, `/requester`, `/admin`. With Spline blocked, the landing text stays readable: 5.56:1 for the headline and 4.54:1 for the paragraph, measured on the screenshot. |
| Hosted, after deploying the new UI (2026-12-02, through Cloudflare) | `scene-check.mjs https://taskfiber.texlabs.org`: 14 of 14. Worker, real browser: node online 12.2 s → qualified 27.9 s → payout channel ready 117.1 s → batch paid into the browser node 3.4 s after submit (the page said 2.7 s). |
| Review | A review found that if Spline is blocked (ad blocker, venue filter, outage), Chrome fades in its light-grey error page (`load` fires for it too) and white text became unreadable (1.36:1). **Fixed:** a scrim over the scene (darker on the left) and a dark halo on text that sits on the scene; panels turn the halo off. |
| Requester, real browser | Node online 11.1 s → funded from the browser node at 108.0 s → refund paid at 114.6 s. |
| Full demo (`full-demo.mjs --sample pets`) | Requester funded at 112.7 s; worker qualified 134.3 s, channel ready 203.2 s, **paid 1.4 s after submit** (the page said 1.0 s); random clicker blocked; 89 released results downloaded; refund at 243.9 s. |

### Every browser and phone (2026-12-02)

The 3D background and the hero are TaskFiber's own WebGL now (no Spline), and the phone pass changed inputs, tap
targets, safe areas and digits. Engines: the system's Chrome; Playwright 1.65.2's Firefox 159 and WebKit 27.2 (Safari's
engine); the iPhone 13 profile (WebKit, touch, 390×664) and the Pixel 7 profile (Chrome, 412 px). Local production
build on CKB testnet (with `INSECURE_COOKIES=1`), then the hosted app.

| Run | Result |
| --- | --- |
| `scene-check.mjs`, local and hosted | All checks pass in chrome, firefox, webkit, iphone and pixel: isolated; one background canvas that draws and moves; the knot animates and draws; still frames under reduced motion; CSS fallback after a lost context, back on restore; follows a rotation; one canvas after client-side navigation; white text 9.99–13.02:1 (headline) and 8.19–8.53:1 (paragraph); fallback without WebGL (Chrome, Firefox; WebKit has no switch); no sideways scroll at phone width. |
| `phone-audit.mjs`, local and hosted | All pages pass on iphone and pixel: inputs ≥ 16 px, targets ≥ 44 px, nothing wider than the screen or cut off at its edge, the operator view signed in. Before the pass: 14 px inputs, 17 px nav links, 10 px step dots; the requester dashboard cut off at 415 px on a 390 px screen. |
| `old-browser-check.mjs` | Without `Atomics.waitAsync`: the "Update your browser" message, no node form. |
| Requester flow, WebKit | Node online 14.5 s → funded from the browser node 146.9 s → **top-up 30 CKB** 252.0 s → refund 259.0 s. |
| Requester flow, Firefox | Node online 12.1 s → funded 144.6 s → top-up 30 CKB 258.1 s → refund 261.9 s. |
| Requester flow, Chrome (`--keep-open`, for the worker runs) | Node online 10.3 s → funded 167.3 s. |
| Requester flow, iPhone profile | First run: a test bug (it waited for the header's "Node online", which phones show as a dot). Second run: node online 16.1 s → funded 108.4 s → **the top-up channel never became ready**: the platform's node showed it `AwaitingChannelReady` with the funding transaction committed 69 blocks earlier; the browser node never sent `channel_ready`. Third run: node online 14.3 s → funded 106.1 s → top-up 210.7 s → refund 218.6 s. Four more runs (fund + top-up + refund, with the browser node's log kept): all passed, top-up 75–125 s after the click. |
| Worker flow, Firefox | Node online 10.6 s → **paid 1.4 s after submit**. |
| Worker flow, WebKit, then cash-out | Node online 10.9 s → qualified 24.6 s → channel ready 122.8 s → **paid 3.4 s after submit** → cash-out: 103.99999472 CKB reached the typed address (tx `0x2d5bb000…`) about 12 s after the click. |
| Worker flow, iPhone profile (answers tapped) | Node online 11.9 s → **paid 1.4 s after submit**. |
| Worker flow, Pixel profile (answers tapped) | Node online 8.8 s → **paid 1.3 s after submit**. |
| Hosted worker flow, WebKit | Node online 11.3 s → qualified 26.7 s → channel ready 111.7 s → paid 10.2 s after submit. The server's log puts the time in the browser node: 3.9 s to make the invoice, 5.5 s to settle the payment (Chrome on the same host: 3.4 s in all). Real Safari not measured yet. |
| Found and fixed | The shared demo session could not sign in to the operator view (403, the demo's read-only rule); a test that waited for the header's "Node online", which phones show as a dot. |
| Review (whole branch) | Found that no sticky element stuck, in any engine: `overflow-x: hidden` on both html and body made body a scroll container, so the labeler's Submit bar stayed below the fold on phones (measured: top 760 px on a 664 px screen) and the header scrolled away. The flows had passed because `locator.tap()` scrolls first. **Fixed** with `overflow-x: clip`; the phone flow now checks that Submit is on screen and taps it where it is, and the phone audit checks the header after scrolling. Also found and fixed: the gold-answer selects of an uploaded file (11 px, 34 px tall), 14 px inputs on a phone held sideways (wider than the sm breakpoint), and "Image classification" spilling out of its card at 390 px. |

**The scene's cost, measured (review finding).** The delay of a zero timeout on /work (60 samples) and the frames a
second, with the scene animating and with it still (reduced motion), on the local production build:

| Engine | Animating | Still |
| --- | --- | --- |
| Chrome | p95 5.6 ms, 76 fps | p95 6.0 ms, 76 fps |
| WebKit 27.2 (Windows) | p95 62.4 ms, **13 fps** | p95 18.1 ms, 62 fps |
| iPhone profile (WebKit) | p95 48.3 ms (max 78.8), **5 fps** | p95 17.4 ms, 61 fps |

Playwright's WebKit on Windows draws WebGL on the CPU, and the scene starved the page and the browser node: on the
hosted app a WebKit worker's payout took 10.2 s (2.4 s with the scene still), and in one run the node never accepted its
payout channel (the platform logged `channel.not_accepted` after 10 minutes). **Fixed:** a scene that cannot keep 20
frames a second (12 on touch screens) for 4 s settles on a still frame, at once on a known CPU renderer (SwiftShader,
llvmpipe…); frames are capped at 60 a second with a mouse. After the fix: WebKit p95 16.6 ms and iPhone profile 17.8 ms
(the scene settles), Chrome 6.0 ms and Firefox 4.7 ms (still animating). The setup also accepts the same channel again
when TaskFiber's open reaches the node after its ~20 s of accept retries, instead of waiting out the platform's
10 minutes (`components/node/setup-plan.ts`).

**Channel setup in Safari's engine: two causes found and fixed.** Counting every worker and top-up channel set up in
Playwright's WebKit on 2026-12-02 before the fix: about 5 of 16 stalled, with the browser node silent (no accept, the
funding never finished, or no `channel_ready` though the funding transaction was committed). Reloading and unlocking did
not recover the one stall tried.
- **Cause 1, WebKit only:** WebKit bug 325822 (https://github.com/WebKit/WebKit/pull/77821): in a dedicated worker,
  `Atomics.waitAsync` can miss its `Atomics.notify`. fiber-js's database worker waits for requests that way, so a
  missed wake-up froze the node. Others saw it on the same WebKit 27.2. **Fix** (`lib/webkit-wait-async.ts`): on WebKit,
  fiber-js's workers get an `Atomics.waitAsync` that also re-checks the watched value on a timer (1 ms doubling to
  100 ms). Checked in the page: installed in the worker that uses it, on WebKit only.
- **Cause 2, any browser:** the platform node held one cell (locally 8,236 CKB; hosted 94,350 CKB), and fnn cannot spend
  unconfirmed change, so a second channel funded within a minute failed (`capacity not enough`, `FUNDING_ABORTED`; seen
  in Chrome) and the app waited the 10-minute accept timeout. **Fix:** `watchChannels` gives up after a minute on a
  channel the platform no longer lists, and the page asks for a new one (unit-tested). Splitting the platform's balance
  into several cells (`scripts/split-platform-cells.ts`, docs/DEPLOY.md) avoids the abort. Run on 2026-12-02:
  8 cells of 700 CKB from the grant wallet, locally (tx `0x475cb7f5…`) and on vps229 (tx
  `0x0c511465…`); both platform nodes now hold 9 cells. Then two requesters funding at the same moment, Chrome and
  WebKit: both funded (89 s and 107 s) and refunded.

After the fix, local production build, one run at a time:

| Runs | Result |
| --- | --- |
| Worker flow, WebKit ×6 and iPhone profile ×6 | 12 of 12: payout channel ready 91–181 s after start, batch paid 1.3–6.5 s after submit (1.3 s in 9 of 12) |
| Requester flow, iPhone profile ×3 (fund, top-up 30 CKB, refund) | 3 of 3: funded 105–154 s, topped up 216–243 s, refund 4–7 s later |
| Channels in total | 18 of 18 (before: about 11 of 16) |
| Hosted, after deploying the fix (through Cloudflare) | Worker flow WebKit, iPhone profile, WebKit: 3 of 3, channel ready 136–169 s, paid 4.9 s, 1.8 s and 4.4 s after submit (before the fix: one of two hosted WebKit workers never got its channel, the other was paid in 10.2 s) |

The hosted demo projects had run out of items (1 and 0 left). Three projects were added through the requester UI, as
any requester would (requester "Open Lab", funded and topped up over Fiber from a browser node): "Rate assistant
answers", "Cat, dog or other?" and "Which answer is better?", 187 open items in all on 2026-12-02.

The fiber-js console shows "Failed to accept channel: No channel with temp id" in WebKit runs: the hub's open reached the
node after the first accept attempt, which is retried by design (vendor/ckbolt `hub-accept.ts`); the channels became
ready.

### Project fields, CKB mark, minor fixes (2026-12-02, evening)

| Run | Result |
| --- | --- |
| Unit tests | 116 pass: field validation (`domain/details.ts`), the form's mapping, and service tests for each enforced rule (unlisted projects out of the list but reachable by link, sensitive-content consent, the requester's pass mark, the batch cap, the close date and the engine closing the project), the CKB mark (official polygons, accessible name), clearer proxy errors. |
| Requester flow with `--details` (Chrome, local testnet) | Summary, category, tags, organisation, contact, languages, 45-minute batches and a cap of 3 entered through the form; shown on the dashboard; funded 116.2 s. |
| Worker flow on that project (iPhone profile, Chrome) | Paid 3.4 s and 1.3 s after submit; the project page shows the About panel and the rules. |
| Requester flow (WebKit) | Funded 112.9 s, top-up 195.5 s, refund 202.3 s. |
| `scene-check.mjs`, stricter contrast | Text and halo hidden, 95th percentile of the background over three shots, the text's real colour: landing h1 19.4–19.9:1, paragraph 14.3–15.9:1, the worker page's intro (small muted text) 10.3–10.6:1, in Chrome, Firefox, WebKit, iPhone and Pixel profiles. |
| `phone-audit.mjs` (iPhone, Pixel) | All pages pass with the new form (selects, checkbox, radio cards, date input). |
| Hosted, code b8fe506 (re-checked 2026-12-02 night) | `scene-check.mjs` all pass in Chrome, Firefox, WebKit, iPhone and Pixel profiles; `phone-audit.mjs` 11 of 11 on iPhone and Pixel. Two test faults found on the way, not product faults: the scene check ran its page in the background in headless Chrome, and this machine's IPv6 route timed out. |
| Reference video (`scripts/e2e/record-demo.mjs`, local testnet) | Requester funds an unlisted project from a browser node, a worker qualifies and is paid "PAID 4 CKB" with hash and preimage, the requester closes the project and gets the refund, then the operator view: 2:05 with captions, waits cut. |

### Requester API, webhooks, model suggestions, text classification (2026-12-04)

| Run | Result |
| --- | --- |
| Unit tests | 144 pass. New: the migration from schema 2 keeps every row and foreign key and accepts text projects; text items and their file columns; suggestions (refused when not a label or on only some items; check items get the server's guesses, wrong on half; **a worker who accepts every guess fails the qualification**; agreement counted on released results); API keys (only the hash stored, revoked and sixth keys refused, another account cannot revoke, last use recorded at most once a minute); webhooks (signature against a hand-computed HMAC; private, loopback, link-local, CGNAT, multicast and IPv4-mapped addresses refused, and `localhost` never connected to; event mapping and one `results.released` per run; nothing from before the webhook, nothing twice; retries after 30 s, 2 min, 10 min, 1 h, 6 h then failed; a removed webhook's queue never goes to a URL set later). |
| API flow, local testnet (`scripts/e2e/api-requester-flow.mjs`) | **Passed in 19.6 s.** A session made a key (the key itself got 403 on keys and the webhook); webhook test event arrived signed. The key created a text project with model suggestions (100 reviews, budget 20.6976 CKB at 0.2 CKB a label); another account's key got 403 on it and its results. The key registered the spike requester fnn node; the node paid the funding invoice; `project.funded` arrived 0.2 s later. Three simulated workers passed the qualification (9, 10, 9 of 10) and were each paid 4 CKB; three `results.released` events (13, 26, 40 released). 40 results downloaded with the model's guess; CSV with `suggestion,agrees_with_suggestion`; the model agreed on 31 of 40. Closed: `refund.invoice_requested` (7.2576 CKB) 0.8 s later; the node's invoice attached; `refund.paid` and `project.closed` 1.6 s later, the node's invoice Paid. The revoked key got 401. 8 webhooks, all signatures valid, no delivery twice. |
| The signature snippet on `/developers` | Run as shown: true for a good signature, false for a changed body, a 10-minute-old time and a missing `v1`. |
| `phone-audit.mjs` (iPhone, Pixel) | 13 of 13 each, with `/developers` signed out, with a key and a webhook, and as the demo requester. Before the fix: the two panels were cut off at the screen edge (a CSS grid item's default minimum width let the new key widen the column), the "Reveal" button was 37 px wide, and the new "API" header link pushed "Exit" off a Pixel held sideways (the link now shows from 1024 px; the requester page and the landing footer link to the page on every screen). |
| `scene-check.mjs` (Chrome) | All pass, `/developers` added to the "does not scroll sideways at 390 px" list. |
| Production build | `next build` passes. |
| Hosted deploy (vps229, code 7d94795) | Database backed up first (`/root/taskfiber-backups/backup-2026-12-04-pre-api.db`: 6 projects, 748 items). Migrations ran to 6; the same 6 projects and 748 items, `foreign_key_check` empty, the four new tables present. |
| Hosted API check (`scripts/e2e/api-hosted-check.mjs`, moves no money) | **All pass:** a key made from a session, refused on keys and the webhook (403); a text project with guesses created by the key (60 real, 40 check items); guesses on only some real items refused (400); another account's key refused on the project and on closing it (403); the funding invoice for the budget; `https://127.0.0.1/…` refused when saved; `http://` refused; `https://10.0.0.1.nip.io/…` (a public name whose answer is 10.0.0.1) saved but never contacted: "refused: 10.0.0.1.nip.io resolves to a private address (10.0.0.1)"; webhook removed with nothing pending; the revoked key refused (401). |
| Hosted text project for the demo (`seed.ts --sample reviews`, `simulate-workers.ts`) | "Product review sentiment" funded 51.744 CKB over Fiber from `demo-fnn`. One bot round: the random clicker passed the test (8/10) and was **blocked in its first batch** (checks 1/2, 75%, too fast); one careful bot was paid 10 CKB; the other failed a batch on one check item (the rules at work). Demo dashboard: 14 released, the model agreed on 11 of 14; the CSV has `suggestion,agrees_with_suggestion`. |
| Hosted worker on the text project, real browser (`browser-worker-flow.mjs --project …`) | Chrome: qualified 26 s, channel ready 155 s, batch **paid 1.9 s after submit**. iPhone profile: **failed first** (it taps answers by name, and the guess tag inside the button made its name start with "Model's guess"; screen readers heard the same). Fixed (the tag is last in the button) and deployed: qualified 33 s, channel 160 s, **paid 4.5 s after submit**. |
| Hosted `phone-audit.mjs` (iPhone, Pixel), `scene-check.mjs` (Chrome, WebKit) | All pass, `/developers` included. |

### Independent review of the API work, one fix pass (2026-12-04, commit 4a934d6)

| Run | Result |
| --- | --- |
| New tests, each watched failing first | IPv6: `::7f00:1`, `::127.0.0.1`, `::ffff:0:7f00:1` (SIIT), `64:ff9b::a9fe:a9fe` and `64:ff9b::10.0.0.1` (NAT64), `2002:7f00:1::` and `2002:a00:1::1` (6to4), `fec0::1`, `100::1`, `2001::1`, `2001:db8::1`, `3fff::1` refused; `64:ff9b::808:808`, `2002:808:808::1` and a Google IPv6 address accepted. `localhost` refused without naming 127.0.0.1 or ::1. A raw server that sends a status line, then one byte every 100 ms: given up at the 400 ms deadline (before: never). Secret absent from the webhook read, `secretHint` its last 4 characters, not answered on a URL change, new on rotation. A second test event refused while the first is untried; one that failed and waits to retry is replaced. 12 queued events for one account and a test event for another: the other account's event is sent in the same pass, at most 2 of the 12. A webhook removed and set again while its delivery is in flight: the delivery stays failed. An API key cannot swap the registered node (a first node and the same node are fine; a session can change it); an invoice attached with a key must name its payee. |
| Unit tests | **153 pass**; `tsc --noEmit` clean. |
| API flow, local testnet (`api-requester-flow.mjs`) | **Passed again in 24.9 s** with the fixes: the key registered the spike requester node (its first), the fnn refund invoice (it names its payee) was accepted from the key and paid; 8 webhooks, all signed, none twice; model agreed on 38 of 47. |
| `phone-audit.mjs` local and hosted (iPhone, Pixel) | 13 of 13 each, including the "copy it now" secret box after saving a webhook on the page (screenshot checked at 390 px). |
| Hosted deploy (vps229, code 4a934d6) | Database backed up first (`/root/taskfiber-backups/backup-2026-12-04-pre-review.db`). Schema 6, 8 projects and 948 items, `foreign_key_check` empty. |
| Hosted API check, extended (`api-hosted-check.mjs`) | **24 of 24 pass**, adding: the key registers the first node, is refused (403) swapping it, the node unchanged, a session can change it; a new webhook answers its secret and a read gives only the last 4 characters; the nip.io refusal now reads "refused: 10.0.0.1.nip.io resolves to a private address" (no address in brackets); a new test event replaces the failed one. |

### Navigation: the node keeps running, one header (2026-12-04, commits 8608e34 and 203f5b9)

Found by hand: the node locked itself after moving to another page, and clicking Work swapped the landing page's
header for another one.

| Run | Result |
| --- | --- |
| Reproduction, hosted (Chrome) | Node started on /work; Request, API, Work and Back kept it online; the TASKFIBER logo (landing page) and Admin unmounted it: back on /work, "Node locked", same document (no reload). |
| `scripts/e2e/site-navigation.mjs` before the fixes | Red: node locked after the landing page (hosted); the landing page and `/admin` without the shared header, "Node locked" shown to a first-time visitor (local); the fullest header (signed in, a node) cut off Exit at 360 px and the node and Exit at 320 px (local). |
| The same, after (local and hosted 203f5b9) | **Chrome, Pixel and iPhone profile, 15 of 15 each, hosted:** the same header (TaskFiber, Work, Request, API) on `/`, `/work`, `/requester`, `/developers`, `/admin`, with no node state for a first-time visitor; the node online through Request, API, Work, Back, the logo, the footer's Operator link and Work again, never reloaded; the fullest header inside the screen at 390, 360 and 320 px. |
| Real worker payout after the provider moved | Local (Chrome): qualified, channel ready, **paid 3.9 s after submit**. Hosted, iPhone profile, the text project: qualified 28 s, channel ready 165 s, **paid 7.0 s after submit** (4.5 s in the morning; this machine was slow that afternoon). |
| `phone-audit.mjs` (iPhone, Pixel), local and hosted | 13 of 13 each. |
| Unit tests, typecheck | 153 pass; clean. |
| `scene-check.mjs` (Chrome, local) | Every check passed (scene, knot, isolation, contrast, reduced motion, no sideways scroll at 390 px on five pages), then Chrome never exited at `browser.close()`. The same hang with the layouts from before these changes and against the hosted site: this machine that afternoon, not the change. The "without WebGL" check after it did not run; loaded by hand without WebGL, the landing page opened in 0.4 s. |

### The README from a fresh clone (2026-12-06, commits 7786619 and bfd446e)

The organisers' email asks teams to run the README's commands from a fresh checkout. The old steps had never been run
that way, and could not work. `scripts/local-nodes.mjs` replaced them; each run below started from
`git clone` into an empty folder, then followed the README word for word.

| Run | Result |
| --- | --- |
| Windows 11, Node 22.14 | `npm install` 33 s. `node scripts/local-nodes.mjs up` about 6 minutes: fnn v0.10.1 downloaded and its SHA-256 checked, three nodes started, 100,000 CKB from the faucet, the nodes funded in one transaction, both channels ready. `npm run dev` ready in 1.1 s. `npm run seed`: three projects funded over Fiber in 4.7 s. `npm run simulate`: 9 careful-bot batches paid over Fiber, the random clicker blocked by the hidden checks every time. `browser-worker-flow.mjs` (Chrome) against it: node online 13.5 s, qualified 35.6 s, payout channel ready 118.8 s, **paid 7.4 s after submit**. `status` and `stop` then worked. |
| Ubuntu 24.04 (WSL 2), Node 22.22 | `npm install` 14 s. `up` 3 min 32 s, with the Linux build of fnn (SHA-256 checked). `npm run dev`: the landing page and `/work` answer 200, `/api/platform` shows the new platform node. `npm run seed`: three projects funded over Fiber. `npm run simulate`: 10 careful-bot batches paid over Fiber (100 CKB moved to the worker node), the random clicker blocked. `status`, then `stop` stopped all three nodes. No browser run on Linux; the browser side is the same code as on Windows. |
| `npm run check` | vendor check, typecheck, **157 unit tests** pass (4 new: request bodies over the limit refused with 413, while they arrive). |
| `npm audit` after the patches (vitest 3.2.7, postcss 8.5.34, ws 8.23.1 everywhere) | 10 left, from 13. Three are vitest's, in the test runner only (vitest 4 breaks the suite). zod stays on 3 for the vendored CKBolt code; request bodies are now capped at 16 MB before zod sees them. The other six come from CCC's JoyID wallet support (`elliptic`, `abitype`), which TaskFiber does not call. |

### An AI model as a worker (2026-12-07, local, CKB testnet)

Can an AI model pick projects and do the whole worker job by itself? Two free local models
in Ollama 0.40.21 on this laptop (RTX 3050, 4 GB): gemma3:4b and qwen3.5:2b. Two ways in:
`scripts/e2e/ai-worker.mjs` drives the site in Chrome with a browser Fiber node (grant and channel set up by
TaskFiber, as for a person); `scripts/e2e/ai-worker-api.mjs` uses the API only, with the local worker fnn node as its
wallet (it needs a channel with the platform already). The model sees what a worker sees and never an answer; the
report reads the answers from the local database after the run. Projects: fresh copies of the three samples and a
trivial "Simple sums" project (40 check items, 60 real, labels 2–10), funded over Fiber at 0.2 CKB an item.

| Run | Model | Picked by the model | Qualification | Batches paid (time after submit) | Real items right |
| --- | --- | --- | --- | --- | --- |
| Site | gemma3:4b, one-word answer | Rate chatbot answers (pairwise), then Cat, dog or other | 7/10 (not qualified), then 10/10 | 2 of 2 (1.3 s, 1.3 s), 8 CKB | 36/36 |
| Site, sums | gemma3:4b, one-word answer | Simple sums (given) | 9/10 | 2 of 2 (1.3 s, 1.3 s), 8 CKB | 34/36 |
| API, sums | gemma3:4b, reasons first | Simple sums (given) | 10/10 | 2 of 2 (0.8 s, 1.1 s), 6.4 CKB | 28/28 |
| Site, sums | gemma3:4b, reasons first | Simple sums (given) | 10/10 | 2 of 2 (1.3 s, 1.3 s), 8 CKB | 36/36 |
| API | qwen3.5:2b | Cat, dog or other at 0.5 CKB, 1 item left | 10/10 | 1 (0.8 s), then no work left: the script stopped | 1/1 |
| API, switching | qwen3.5:2b | Simple sums, then the other Simple sums when the first ran out | 10/10, 10/10 | 3 of 3 (1.1 s, 1.1 s, 1.3 s), 8.4 CKB | 36/36 |
| Site, switching | qwen3.5:2b | Simple sums, then Product review sentiment | 10/10, 10/10 | 3 of 3 (1.3 s each), 9.6 CKB | 6/6 sums, 29/36 reviews |

- **Every batch that passed was paid over Fiber,** in 0.8–1.3 s, through both ways in. In the four runs whose report compared them, no answer
  the server stored differed from the model's (the site runs press the labeler's keyboard shortcuts); in the first two,
  the server's qualification scores matched the model's own count.
- **Asked for a one-word answer, gemma3:4b said 3 + 2 = 6 and 4 + 4 = 4** (72/75 sums). Asked to reason in one short
  field first, 75/75. Both scripts now ask for the reasoning first.
- **The first API run picked by pay per item** and stopped when its project had one item left. The model now sees what
  each project can pay in total, and the scripts go back to the list and pick again when a project has no work left.
- **The review labels it missed are the ambiguous ones** ("Colour is a bit darker than in the photos": the authors say
  neutral, the model negative); it passed every check item there.
- **What this means for TaskFiber:** the checks measure accuracy, not whether a worker is a person. A model that labels
  well is paid like a person who does.

### The node's wallet and "Open channel" (2026-12-07, local, CKB testnet)

Why: a project on the hosted app stayed "Waiting for funding" overnight. The hosted database showed no
requester grant and no channel request for it, only one funding invoice made at 02:30 UTC and expired unpaid an hour
later: the page had offered "Show invoice" while the node was locked, and nothing showed the node's address, balance or
channels. Now "Your Fiber node" shows them, with "Open channel" from the node's own CKB, and sits beside
"Fund the project" while a project waits for funding.

| Run | Browser | Result |
| --- | --- | --- |
| `own-channel-flow.mjs` | Chrome | 232 CKB to the address read from the page, on chain in 32 s; 150 CKB channel ready 29 s after "Open channel"; funded over it 4.5 s later with no grant (`/api/node/setup` grant `null`); refund paid 7 s after close |
| `own-channel-flow.mjs` | iPhone profile (WebKit) | The same: channel ready 75 s after "Open channel", funded 5 s later, refunded; no element wider than the 390 px screen, with the form open and with the channel listed |
| `browser-requester-flow.mjs --topup 5` | Chrome | The grant path still works with the node panel beside the funding panel: funded in 109 s, topped up, refunded |
| `browser-worker-flow.mjs` | Chrome | The worker page shows the wallet; qualified, payout channel ready, batch paid 1.3 s after submit |
| fnn node through the API (one-off script) | none | `POST /api/node/channel` with an own ref and `shareCkb: 200`, `accept_channel` on the node: ready in 56 s, the node can send 100 CKB |

Unit: 9 new tests (the share rules; the own channel with no grant, its share kept when asked again, funding over it, the
refusals and the 3-channel limit; the setup plan without a grant). 173 in all.

**Independent review** (a second read of the change, 2026-12-07). Each finding fixed was first reproduced by a
test that failed:

| Finding | Test, before → after |
| --- | --- |
| Requests sent together each counted no channels yet, so the limit of 3 did not hold: 8 at once opened 8 channels | `keeps the limit of 3 when many requests arrive at once`: 8 fulfilled → 3 |
| The engine could link a ready channel to another request whose own channel still waited for its accept, then mark the right request aborted | `links each request to its own channel, not to another request's`: the second request was left unlinked → linked |
| In the browser, any error stopped an "Open channel" run, a server hiccup too | `ownRequestEnds`: refusals (4xx) stop it; 5xx, 429 and network errors let it go on |
| The form unlocked when a run reported an error but kept going, so a second run could start beside it | Fixed by holding the form locked until the run ends. The reruns below pass with it; none forced a server error during a run |
| The suggested share was rounded before the reserve was added | One-line fix |

Left as known gaps, in docs/ARCHITECTURE.md: node ids are not proven at registration, the accepted share is not checked
against the asked one, and nothing caps the platform's CKB in own channels. Unit: 176 in all.

Reruns after the fixes (new build, local testnet):

| Run | Browser | Result |
| --- | --- | --- |
| `own-channel-flow.mjs` | Chrome | 232 CKB on chain in 32 s; channel ready 90 s after "Open channel"; funded 4 s later with no grant; refunded 7 s after close |
| `own-channel-flow.mjs` | iPhone profile (WebKit) | 232 CKB on chain in 26 s; channel ready 101 s after "Open channel"; funded 9 s later; refunded 8 s after close |

### Paid in RUSD (2026-12-13, hosted, CKB testnet)

| Run | Result |
| --- | --- |
| Funding an RUSD project over Fiber | An fnn node of TEX Labs holding testnet RUSD opened an RUSD channel to the platform node, which accepted it by itself; the node paid the project's funding invoice (0.3696 RUSD) and the project went active. |
| Worker, real browser (headless Chrome), `browser-worker-flow.mjs --project` | Qualified at 32.6 s; a 250 CKB grant for the reserve, then the platform opened a 15 RUSD channel and the browser node accepted it by itself; payout channel ready at 146.4 s; **batch paid 0.3 RUSD 2.8 s after the submit click** (the page said 1.9 s). |
| Found and fixed | A worker who joined an unlisted project through its link got no payout channel setup and no "Your projects" entry: the project was missing from `/api/work/projects`. Fixed, with a unit test. |

### An AI agent as a worker on the hosted site (2026-12-16)

gemma3:4b in Ollama on a laptop (Apple M1 Pro), with its own fnn v0.10.1 node funded from the testnet faucet, ran
`scripts/e2e/ai-worker-api.mjs` against https://taskfiber.texlabs.org with an API key:
- it picked "Cat, dog or other?" (0.2 CKB an item) and passed the qualification 10/10;
- the platform opened a channel that the node accepted (ready 72 s after the accept);
- **a batch of 20 was paid 4 CKB 3.1 s after submit**.

The agent's node reached the platform node through an SSH tunnel to its TCP port: fnn 0.10.1 cannot dial the public
WebSocket address, and a public TCP address for agent nodes is not open yet.

## Edge cases

| Case | How it was tested | Result |
| --- | --- | --- |
| Payment failure mid-batch | Unit: the fake node fails the next 2 payments. Testnet: the payee's fnn node stopped after making its invoice (`scripts/e2e/edge-offline-payee.ts`). | Unit: retried with backoff (5 s, 30 s), paid on attempt 3, never twice. Testnet: while the payee was offline the payout waited ("the payee's node is offline", 0 attempts used). Paid on the first attempt once the node came back (32 s in all). |
| Worker submits twice | Unit | Second submit refused ("already submitted"); one payout only. |
| Requester budget runs out | Unit, and seen on testnet | Batches are issued only up to what the escrow can pay. Then "The project's budget is used up. The requester can top it up." A top-up re-enables batches (unit). On testnet both demo projects ran out: 1.4 labels per item is an estimate, and the clicker's random labels caused extra tiebreak labels. |
| Node restart | Testnet: the platform fnn stopped and started again; the payee fnn stopped and started (above) | The app kept serving pages. After the restart the next batch was paid normally (6 CKB), and the spike nodes reconnected by themselves. Not tested: a crash *while* a payment is in flight. The code keeps such a payout in `sending` and decides only from `get_payment`, but no real test has forced it. |
| All three labels differ | Unit; seen on testnet (image project) | Item marked needs-review. The requester picks the label in the dashboard. |
| Batch not submitted in 30 min | Unit | Expired; reservation released; items back to the queue. |
| Payout nobody collects for 24 h | Unit | Voided; labels stop counting; items requeued; reservation released. |
| Invoice checks | Unit | Refused: wrong amount, another node's invoice, expiring within 5 min, garbage, someone else's payout. |
| Results before payment | Unit, integration, every run | No result is listed or exported until every label behind it is paid. |

## Issues found and fixed during testing

The ones that changed product behaviour:
- **Liquidity math (F5).** Channel balances already exclude the reserve; it was being subtracted twice.
- **Payout latency.** First 14.8 s, mostly polling. The API now pays as soon as the invoice arrives, and the worker page wakes its invoice responder after a passed batch: the worker page now shows "Paid · 1.0 s after you submitted", and bots are paid in about 2 s.
- **Gold answers in public files (P1).** Samples moved server-side; image names randomized.
- **Demo story (P2).** The clicker now goes first and barely qualifies, so the block shows up.
- **Production build (N6).** Output tracing walked locked files; excludes and `.dockerignore` added.
- **Mobile landing.** The title overflowed a 390 px screen; it is now sized to fit.

## Not tested yet

- Real Safari (macOS, iPhone) and real Android hardware. WebKit 27.2 and the phone profiles ran here
  (docs/PHONE_CHECKLIST.md is the real-device check).
- Firefox before 145 cannot run fiber-js 0.10.1 (no `Atomics.waitAsync`; measured on Firefox 141 on 2026-11-30); the
  app tells its users to update. Firefox 159 runs the full product (above).
- A requester's own browser node opening an RUSD channel with its own RUSD (the worker side and RUSD funding ran).
- Load: many workers at once. The engine pays sequentially (spike S5: 50 payments, p50 137 ms; 10 in parallel, 100/100).

## Known limitations found while testing

- **Channel setup in Safari's engine stalled in about 1 of 3 tries until 2026-12-02** (WebKit bug 325822, and the
  platform's single cell): both fixed, 18 of 18 channels after ("Every browser and phone" above). Real Safari on Apple
  hardware not yet tried. The platform nodes hold 9 cells since 2026-12-02, so up to 9 channels can be funded at once;
  a further one in the same minute is given up after a minute and opened again. Run the split again as cells are used.

- **Top-up from the browser node: fixed on 2026-12-01.** After the first funding, the requester's channel holds little
  more than its reserve, so a top-up gets its own grant and channel, sized to its amount (ref `topup:<fundingId>`).
  Tested on testnet (`browser-requester-flow.mjs --topup 20`): 20 CKB topped up 61 s after clicking "Add CKB". The
  grant confirmed in 16 s and the channel was ready 43 s later. The project was then refunded as usual. A top-up small
  enough for the old channel's 5 CKB margin is paid at once (5 CKB: 1.3 s).
- **A worker who cashes out** closes the only payout channel. Fixed the same night: such a node can get up to two refill
  grants, then a new channel (unit-tested; not yet run in a browser).
- **The seeded demo requester** pays from an fnn node (`demo-fnn` on the server). Its refunds need that node to make
  an invoice, and nothing answers the invoice request for it, so the demo projects are not closed. Requesters who use
  the browser node do not have this problem.
