# Lessons learned

Mistakes and surprises met while building TaskFiber, so they are not repeated. Add an entry whenever something goes wrong, with what happened, why, and the rule that prevents it next time.

## Fiber and CKB facts (measured, not assumed)

| # | What happened | Rule |
| --- | --- | --- |
| F1 | A worker node holding 101 CKB could not accept a 100 CKB channel: "can not create change cell, left capacity=0.99". The channel ended FUNDING_ABORTED, and topping up did not revive it. | The node putting X CKB into a channel needs X plus at least 61 CKB for the change cell. The worker grant is 170 CKB for a 100 CKB share. |
| F2 | `tlc_expiry_limit` of 220 minutes was refused: "too small for random expiry reserve 14400000". | `tlc_expiry_limit` must cover the payee's final expiry delta plus fnn's 4 h random reserve. Use 420 minutes for payouts. |
| F3 | Without `tlc_expiry_limit`, the payer adds a random expiry of up to 14 days. | Always set `tlc_expiry_limit` on payouts. |
| F4 | Hop hints were refused: "invoice does not support hop hints". | Hop hints need an invoice made with `allow_trampoline_routing: true`. |
| F5 | We subtracted the 99 CKB reserve from `list_channels` balances, but fnn already leaves it out: a 1,000 + 100 CKB channel lists 900 in all. | Before writing balance math, print real RPC output and check what a field means. Tests on fakes cannot catch a wrong unit. |
| F6 | `list_channels` omits closed channels, so the S1 spike waited forever for a channel that had failed. | Look for failures with `only_pending` and `failure_detail` (or `include_closed`), not only for success. |
| F8 | fiber-js 0.10.1 panicked in Firefox 141 at start ("Atomics.waitAsync is not a function", fiber-wasm-db-worker). Firefox has had `Atomics.waitAsync` since 145: Firefox 159 and WebKit 27.2 (Safari's engine) run the node (2026-12-02). | Check `Atomics.waitAsync` before starting a browser node, and tell users of older browsers to update (Firefox 145+, Safari 16.4+). Test every browser we claim to support, and name the version measured. |
| F7 | A browser (WASM) node cannot listen. A full page reload stops it, and it stays locked until the password is typed again. | The platform never dials browser nodes; they dial it. Keep the node in a layout shared by all app pages, and navigate client-side. |

## Next.js, TypeScript, tests

| # | What happened | Rule |
| --- | --- | --- |
| N1 | A page file exported a constant (`STANDING`). Next.js App Router pages may only export the page and its config. | Shared constants and types live in components/ or lib/, not in page files. |
| N2 | `readEnv(e: NodeJS.ProcessEnv)` stopped compiling once Next's types made `NODE_ENV` required. | Type env readers as `Record<string, string \| undefined>`. |
| N3 | Playwright's `isEnabled()` waits up to 30 s for an element that does not exist yet, so each item of the test took 30 s. | Check `count()` before `isEnabled()` or `isVisible()` in loops. |
| N4 | A test helper assumed every payload had a `prompt` (the image items have none). A test expected one fraud flag where two were right. A hand-computed amount in a test was wrong. | Write test helpers per task type. Compute expected values step by step (and say how in a comment). When a test fails, first ask whether the test or the code is wrong. |
| N6 | `next build` failed: Turbopack's file tracing read the whole project, including the running spike nodes' locked store files (os error 32). The cause is runtime file access built from `process.cwd()`. | Keep `outputFileTracingExcludes` (spikes, docs, tests, scripts, deploy), and stop the spike nodes before a local production build. Docker builds have `.dockerignore`. |
| N7 | In `next dev`, the landing animation looked broken: the page kept reloading, because files were written inside the project (a test script, then `data/` state) while the dev server watched it. | Keep runtime state outside the repository locally (`DATABASE_PATH=../taskfiber-state/…`). Never create files in the project while a browser test runs. Judge visuals on a production build. |
| N8 | `page.evaluate(fetch…)` died with "Execution context was destroyed" on a dev-mode reload. | Set cookies through `page.context().request`, not `page.evaluate`. |
| N9 | A wide header made the whole phone page scroll sideways; the fix `overflow-x-hidden` on the page wrapper would have broken the sticky header (it makes a scroll container). | Check every page at 390 px. Use `overflow-x-clip`, not `overflow-x-hidden`, around sticky elements. |
| N10 | "The latest grant" was picked with `ORDER BY created_at DESC`: two rows written in the same millisecond (or under a test's fixed clock) tie, and the old one could win. | When "latest" matters, break ties with `rowid DESC` (or an autoincrement id). |
| N11 | On a phone the requester dashboard's right column was 415 px wide on a 390 px screen, cut off at the edge: a grid track of `1fr` cannot shrink below its content (a wide table), and the layout's `overflow-x-clip` hid the overflow, so the scrollWidth check passed. | Page grids use `grid-cols-1` and `minmax(0,1fr)` tracks. The phone audit checks every element's edges, not only scrollWidth. |
| N5 | We almost uppercased invoices for a denser QR code without checking that fnn parses uppercase invoices. | No unverified "optimizations" on payment data. |

## Product and security

| # | What happened | Rule |
| --- | --- | --- |
| P1 | The first sample dataset was in `public/`: anyone could download the gold answers. Image file names from the source datasets (breed names) would reveal labels too. | Gold answers and source maps stay server-side (`data/samples`). Projects are created from samples by name. Served item files get random names. |
| P2 | The first simulator run never showed the random clicker being blocked. Careful bots used up the items first, and the clicker qualified at 10/10, which needs several misses to block. | Design demo scripts around the story the video must show: the clicker goes first and barely passes (8/10). Leave items for people. |
| P4 | The first browser test of top-up passed without testing anything: 5 CKB fitted in the old channel's 5 CKB margin, so the new-channel path never ran. | Size a test's inputs so they force the branch it claims to test, and check the logs to confirm which path ran. |
| P5 | On the hosted app, `/api/demo/login` redirected judges to `https://0.0.0.0:3200/requester`: `new URL(path, req.url)` takes the container's address behind the tunnel. Locally the two are the same, so no local test could catch it. | Redirect with a relative `Location`, never an absolute URL built from `req.url`. Check every redirect and link through the real hostname after a deploy. |
| P6 | The judges' demo login shared one requester account with full rights: the first visitor to click "Close project" would have ended the demo for everyone, with the refund stuck (the demo node answers no invoice requests). Seen only when looking at the hosted dashboard as a judge would. | Anything shared by every visitor is read-only on the server, not just hidden in the UI. Walk the hosted demo as a stranger and ask what each button does to the next stranger. |
| P7 | The new template embeds a Spline scene in an iframe from Spline's servers. Under TaskFiber's isolation headers (COEP require-corp, needed by the browser node) a plain iframe shows an error page; only a `credentialless` iframe renders, and only in Chromium browsers. Also: the template's purple only shows while the scene loads; the scene itself is near-black navy. | Before adopting any third-party embed, load it inside a page with TaskFiber's real headers and look at it, in every supported browser. Screenshot a template's live parts instead of reading its code. |
| P8 | For two days the docs and the app told Firefox users that the node cannot run, from one measurement on Playwright's Firefox 141; Firefox 145 (Nov 2025) had fixed it. | A browser-support claim carries the browser version and date it was measured, and is re-measured before the submission repeats it. |
| P9 | The template's display font (Audiowide) has a slashed zero: "0 payouts" and "0.5 CKB" read as "⊘". Seen only when the UI showed real numbers on a phone screenshot. | Look at a display font's digits (0, 1, 4) in real data before adopting it; a digits-only face (`unicode-range`) can fix them without changing the letters. |
| P3 | Pay-first-release-after depends on a query (`releasedResults`), not on a flag that could drift. | Derive "released" from payments every time. Never cache it. |
