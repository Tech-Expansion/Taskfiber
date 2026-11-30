// PREP-WEEK SPIKE S2 (2026-11-30). Not product code.
//
// Hold invoice lifecycle on two fnn v0.10.1 testnet nodes, over the S1 channel (platform pays, worker receives):
//   A) new_invoice(payment_hash, sha256) -> platform send_payment -> Received (held) -> settle_invoice -> Paid
//   B) same, then cancel_invoice while Received -> payer sees Failed (InvoiceCancelled)
// Records the held TLC's expiry to compute how long the hold could last.
// RPC per v0.10.1 README (new_invoice: payment_hash => hold invoice; settle_invoice; cancel_invoice; get_invoice;
// list_channels pending_tlcs) and ckbolt-hub/docs/research/fiber-node.md sections 2.1 and 7.1.
//
//   node s2-hold-invoice/run.mjs [holdSeconds=60] [finalExpiryDeltaMinutes=180]

import { writeFileSync } from "node:fs";
import { ckb, fmtCkb, hex, logLine, rpc, sleep, waitFor } from "../lib/rpc.mjs";
import { newPreimage, pubkeyOf, sha256Hex } from "../lib/fnn.mjs";

const holdSeconds = Number(process.argv[2] ?? 60);
const finalExpiryDeltaMs = Number(process.argv[3] ?? 180) * 60_000;
const COMMITMENT_DELAY_MS = 4 * 3600_000; // default commitment_delay_epoch = 1 epoch ~ 4 h (open_channel doc)
const EARLY_FAIL_MARGIN_MS = Math.floor((COMMITMENT_DELAY_MS * 2) / 3) + 60_000; // fiber-node.md 7.1

const out = { spike: "S2", date: new Date().toISOString(), holdSeconds, finalExpiryDeltaMinutes: finalExpiryDeltaMs / 60_000 };
const platformPub = await pubkeyOf("platform");

async function heldTlc(hash) {
  const { channels } = await rpc("worker", "list_channels", { pubkey: platformPub });
  for (const c of channels) for (const t of c.pending_tlcs ?? []) if (t.payment_hash === hash) return t;
  return null;
}

async function holdRun(label, finish) {
  const preimage = newPreimage();
  const hash = sha256Hex(preimage);
  const inv = await rpc("worker", "new_invoice", {
    amount: hex(ckb(2)),
    currency: "Fibt",
    description: `S2 ${label}`,
    payment_hash: hash,
    hash_algorithm: "sha256",
    expiry: hex(900),
    final_expiry_delta: hex(finalExpiryDeltaMs),
  });
  const t0 = Date.now();
  await rpc("platform", "send_payment", { invoice: inv.invoice_address });
  await waitFor("Received", async () => (await rpc("worker", "get_invoice", { payment_hash: hash })).status === "Received", { timeoutMs: 120_000, intervalMs: 200 });
  const receivedMs = Date.now() - t0;
  const tlc = await heldTlc(hash);
  const expiryMs = tlc ? Number(BigInt(tlc.expiry)) : null;
  const run = {
    label,
    hash,
    msToReceived: receivedMs,
    payerStatusWhileHeld: (await rpc("platform", "get_payment", { payment_hash: hash })).status,
    heldTlc: tlc ? { status: tlc.status, expiry: new Date(expiryMs).toISOString() } : null,
    tlcExpiresInMinutes: tlc ? Math.round((expiryMs - Date.now()) / 60_000) : null,
    // A held TLC is failed with ExpiryTooSoon once expiry < now + 2/3 commitment delay + 60 s.
    safeHoldWindowMinutes: tlc ? Math.round((expiryMs - EARLY_FAIL_MARGIN_MS - Date.now()) / 60_000) : null,
  };
  logLine(label, "held", JSON.stringify(run));
  await sleep(holdSeconds * 1000);
  run.statusAfterHold = (await rpc("worker", "get_invoice", { payment_hash: hash })).status;
  run.tlcStillHeld = Boolean(await heldTlc(hash));
  const t1 = Date.now();
  await finish(hash, preimage);
  const final = await waitFor("payer final status", async () => {
    const p = await rpc("platform", "get_payment", { payment_hash: hash });
    return p.status === "Success" || p.status === "Failed" ? p : null;
  }, { timeoutMs: 120_000, intervalMs: 200 });
  run.msFinishToPayerFinal = Date.now() - t1;
  run.payerFinal = { status: final.status, error: final.failed_error ?? null, preimageMatches: final.payment_preimage === preimage };
  run.invoiceFinal = (await rpc("worker", "get_invoice", { payment_hash: hash })).status;
  logLine(label, "done", JSON.stringify(run.payerFinal), run.invoiceFinal);
  return run;
}

out.settle = await holdRun("settle", (hash, preimage) => rpc("worker", "settle_invoice", { payment_hash: hash, payment_preimage: preimage }));
out.cancel = await holdRun("cancel", (hash) => rpc("worker", "cancel_invoice", { payment_hash: hash }));

// Negative checks from the docs-vs-code notes: a final_expiry_delta below 160 min, and a wrong preimage.
try {
  await rpc("worker", "new_invoice", { amount: hex(ckb(1)), currency: "Fibt", payment_hash: sha256Hex(newPreimage()), hash_algorithm: "sha256", final_expiry_delta: hex(159 * 60_000) });
  out.minFinalExpiryDelta = "159 min accepted";
} catch (e) {
  out.minFinalExpiryDelta = `159 min rejected: ${e.message}`;
}

const channels = (await rpc("platform", "list_channels", { pubkey: await pubkeyOf("worker") })).channels;
out.channelAfter = channels.map((c) => ({ local: fmtCkb(c.local_balance), remote: fmtCkb(c.remote_balance), pendingTlcs: c.pending_tlcs.length }));

writeFileSync(new URL("./result.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
