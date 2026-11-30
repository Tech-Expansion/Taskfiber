// PREP-WEEK SPIKE S3 add-on (2026-11-30). Not product code.
//
// What a payout does when the worker's node is offline (a closed browser tab), and how soon payouts work again
// after it comes back. Uses the S1 channel. Steps:
//   1. worker makes an invoice; 2. stop the worker node (nodes.ps1 stop is done by the caller between phases);
//   3. platform pays: record how fast it fails, and the error; 4. caller restarts the worker;
//   5. measure time until a fresh payout succeeds.
//   node s3-worker-onboarding/offline-worker.mjs invoice            -> prints an invoice made by the worker
//   node s3-worker-onboarding/offline-worker.mjs pay <invoice>      -> platform pays it with tlc_expiry_limit, prints the outcome
//   node s3-worker-onboarding/offline-worker.mjs recover            -> retries a fresh 1 CKB payout every 2 s until success

import { ckb, hex, logLine, rpc, sleep } from "../lib/rpc.mjs";
import { payAndWait } from "../lib/fnn.mjs";

const [cmd, arg] = process.argv.slice(2);
// Keep the outgoing TLC short (S2 found payers otherwise add days of random expiry). fnn v0.10.1 refuses a limit
// below final_expiry_delta + its 4 h "random expiry reserve" ("tlc_expiry_limit 13200000 is too small for random
// expiry reserve 14400000"), so the floor is 160 + 240 = 400 min; use 420.
const TLC_EXPIRY_LIMIT_MS = 420 * 60_000;

if (cmd === "invoice") {
  const inv = await rpc("worker", "new_invoice", { amount: hex(ckb(1)), currency: "Fibt", description: "S3 offline test", expiry: hex(3600) });
  console.log(inv.invoice_address);
} else if (cmd === "pay") {
  const t0 = Date.now();
  let r;
  try {
    r = await payAndWait("platform", arg, { timeoutMs: 180_000, extra: { tlc_expiry_limit: hex(TLC_EXPIRY_LIMIT_MS) } });
  } catch (e) {
    r = { status: "send_error", error: e.message };
  }
  logLine("offline pay", JSON.stringify({ ...r, wallMs: Date.now() - t0 }));
} else if (cmd === "recover") {
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    let r;
    try {
      const inv = await rpc("worker", "new_invoice", { amount: hex(ckb(1)), currency: "Fibt", description: `S3 recover ${i}`, expiry: hex(600) });
      r = await payAndWait("platform", inv.invoice_address, { timeoutMs: 30_000, extra: { tlc_expiry_limit: hex(TLC_EXPIRY_LIMIT_MS) } });
    } catch (e) {
      r = { status: "error", error: e.message };
    }
    if (r.status === "Success") {
      logLine("recovered", JSON.stringify({ attempts: i + 1, secondsSinceStart: ((Date.now() - t0) / 1000).toFixed(1), payMs: r.ms }));
      break;
    }
    if (i % 5 === 0) logLine("not yet", r.status, r.error ?? "");
    if (Date.now() - t0 > 300_000) {
      logLine("gave up after 300 s");
      break;
    }
    await sleep(2000);
  }
}
