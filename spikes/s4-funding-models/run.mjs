// PREP-WEEK SPIKE S4 (2026-11-30). Not product code.
//
// Requester funding models on three fnn v0.10.1 testnet nodes: requester -> platform (private channel opened here),
// platform -> worker (the S1 channel).
//   (a) escrow-like: the requester pays one platform invoice for the whole budget; later the platform refunds the
//       unspent part by paying a requester invoice.
//   (b) direct: the requester's node pays a worker invoice itself, routed through the platform
//       (send_payment.hop_hints for the private last hop, v0.10.1 README "send_payment").
//
//   node s4-funding-models/run.mjs [budgetCkb=300] [refundCkb=50] [payoutCkb=5]

import { writeFileSync } from "node:fs";
import { ckb, fmtCkb, hex, logLine, rpc, waitFor } from "../lib/rpc.mjs";
import { ensureConnected, payAndWait, pubkeyOf } from "../lib/fnn.mjs";

const budgetCkb = Number(process.argv[2] ?? 300);
const refundCkb = Number(process.argv[3] ?? 50);
const payoutCkb = Number(process.argv[4] ?? 5);
const out = { spike: "S4", date: new Date().toISOString() };

// Channel requester -> platform.
const platformPub = await ensureConnected("requester", "platform");
let ready = (await rpc("requester", "list_channels", { pubkey: platformPub })).channels.find((c) => c.state.state_name === "ChannelReady");
if (!ready) {
  const t0 = Date.now();
  await rpc("requester", "open_channel", { pubkey: platformPub, funding_amount: hex(ckb(1000)), public: false });
  ready = await waitFor("requester channel ready", async () => {
    const pending = (await rpc("requester", "list_channels", { pubkey: platformPub, only_pending: true })).channels;
    const failed = pending.find((c) => c.failure_detail);
    if (failed) return { failed: failed.failure_detail };
    return (await rpc("requester", "list_channels", { pubkey: platformPub })).channels.find((c) => c.state.state_name === "ChannelReady");
  }, { timeoutMs: 900_000, intervalMs: 3_000 });
  if (ready.failed) throw new Error(ready.failed);
  out.requesterChannelOpenToReadySeconds = Math.round((Date.now() - t0) / 1000);
  logLine("requester channel ready in", out.requesterChannelOpenToReadySeconds, "s");
}

// (a) Fund the budget once, then refund the unspent part.
const fundInv = await rpc("platform", "new_invoice", { amount: hex(ckb(budgetCkb)), currency: "Fibt", description: "S4 project budget", expiry: hex(900) });
out.a_fund = await payAndWait("requester", fundInv.invoice_address);
logLine("(a) fund", JSON.stringify(out.a_fund));
const refundInv = await rpc("requester", "new_invoice", { amount: hex(ckb(refundCkb)), currency: "Fibt", description: "S4 refund of unspent budget", expiry: hex(900) });
out.a_refund = await payAndWait("platform", refundInv.invoice_address);
logLine("(a) refund", JSON.stringify(out.a_refund));

// (b) The requester pays a worker invoice through the platform; the last hop is private, so pass a hop hint.
const workerPub = await pubkeyOf("worker");
const pw = (await rpc("platform", "list_channels", { pubkey: workerPub })).channels.find((c) => c.state.state_name === "ChannelReady");
const hint = { pubkey: platformPub, channel_outpoint: pw.channel_outpoint, fee_rate: pw.tlc_fee_proportional_millionths, tlc_expiry_delta: pw.tlc_expiry_delta };
out.b_hint = hint;
// First run (12:42 UTC): a plain invoice + hop_hints was refused: "invoice does not support hop hints".
// The v0.10.1 README says hop hints need an invoice made with allow_trampoline_routing.
async function tryDirect(label, invoiceExtra, payExtra) {
  try {
    const inv = await rpc("worker", "new_invoice", { amount: hex(ckb(payoutCkb)), currency: "Fibt", description: `S4 ${label}`, expiry: hex(900), ...invoiceExtra });
    return await payAndWait("requester", inv.invoice_address, { extra: payExtra });
  } catch (e) {
    return { status: "send_error", error: e.message };
  }
}
out.b_direct_trampolineInvoice_hint = await tryDirect("direct, trampoline invoice + hint", { allow_trampoline_routing: true }, { hop_hints: [hint] });
logLine("(b) trampoline invoice + hint", JSON.stringify(out.b_direct_trampolineInvoice_hint));
out.b_direct_trampolineInvoice_noHint = await tryDirect("direct, trampoline invoice, no hint", { allow_trampoline_routing: true }, {});
logLine("(b) trampoline invoice, no hint", JSON.stringify(out.b_direct_trampolineInvoice_noHint));
out.b_direct_plain_noHint = await tryDirect("direct, plain invoice, no hint", {}, {});
logLine("(b) plain invoice, no hint", JSON.stringify(out.b_direct_plain_noHint));

const bal = async (from, to) =>
  (await rpc(from, "list_channels", { pubkey: to })).channels.map((c) => ({ local: fmtCkb(c.local_balance), remote: fmtCkb(c.remote_balance) }));
out.balances = { requesterToPlatform: await bal("requester", platformPub), platformToWorker: await bal("platform", workerPub) };
for (const k of Object.keys(out)) if (out[k]?.fee) out[k].fee = fmtCkb(out[k].fee);

writeFileSync(new URL("./result.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
