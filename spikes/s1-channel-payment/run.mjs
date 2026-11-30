// PREP-WEEK SPIKE S1 (2026-11-30). Not product code.
//
// Two fnn v0.10.1 nodes on CKB testnet (platform, worker). The platform opens a private CKB channel to the worker,
// then pays one worker invoice. The worker holds only a small on-chain "reserve grant", to learn the minimum a
// new worker needs to auto-accept. Writes results/s1.json.
//
//   node s1-channel-payment/run.mjs [channelCkb=1000]

import { writeFileSync } from "node:fs";
import { ckb, fmtCkb, hex, logLine, rpc, waitFor } from "../lib/rpc.mjs";
import { capacityOf } from "../lib/ckb.mjs";
import { ensureConnected, payAndWait, readyChannel } from "../lib/fnn.mjs";

const channelCkb = Number(process.argv[2] ?? 1000);
const out = { spike: "S1", date: new Date().toISOString(), fnn: "v0.10.1", network: "CKB testnet" };

const workerInfo = await rpc("worker", "node_info", null);
out.workerOnChainBefore = fmtCkb(await capacityOf(workerInfo.default_funding_lock_script));
out.workerAutoAcceptContribution = fmtCkb(workerInfo.auto_accept_channel_ckb_funding_amount);
out.workerAutoAcceptMinFunding = fmtCkb(workerInfo.open_channel_auto_accept_min_ckb_funding_amount);
logLine("worker on-chain", out.workerOnChainBefore, "CKB; auto-accept adds", out.workerAutoAcceptContribution);

const workerPub = await ensureConnected("platform", "worker");
logLine("platform connected to worker", workerPub);

let channel = await readyChannel("platform", workerPub);
if (!channel) {
  const oldIds = new Set((await rpc("platform", "list_channels", { pubkey: workerPub, only_pending: true })).channels.map((c) => c.channel_id));
  const t0 = Date.now();
  const { temporary_channel_id } = await rpc("platform", "open_channel", {
    pubkey: workerPub,
    funding_amount: hex(ckb(channelCkb)),
    public: false,
  });
  logLine("open_channel", temporary_channel_id);
  let lastState = "";
  channel = await waitFor(
    "ChannelReady",
    async () => {
      // Ready channels come from the default listing; opening and failed ones only with only_pending.
      const ready = (await rpc("platform", "list_channels", { pubkey: workerPub })).channels;
      const pending = (await rpc("platform", "list_channels", { pubkey: workerPub, only_pending: true })).channels;
      const c = ready[0] ?? pending.find((p) => !oldIds.has(p.channel_id));
      const s = JSON.stringify(c?.state);
      if (s !== lastState) {
        logLine("state", s, c?.failure_detail ?? "");
        lastState = s;
      }
      if (c?.failure_detail) return { failed: c.failure_detail };
      return c?.state?.state_name === "ChannelReady" ? c : null;
    },
    { timeoutMs: 900_000, intervalMs: 2_000 },
  );
  if (channel.failed) {
    out.openFailed = channel.failed;
    console.log(JSON.stringify(out, null, 2));
    process.exit(1);
  }
  out.openToReadySeconds = Math.round((Date.now() - t0) / 1000);
}
out.channel = {
  id: channel.channel_id,
  outpoint: channel.channel_outpoint,
  localBalance: fmtCkb(channel.local_balance),
  remoteBalance: fmtCkb(channel.remote_balance),
};
out.workerOnChainAfterOpen = fmtCkb(await capacityOf(workerInfo.default_funding_lock_script));
logLine("ready", JSON.stringify(out.channel));

// One payment: the worker invoices 1 CKB, the platform pays it.
const inv = await rpc("worker", "new_invoice", { amount: hex(ckb(1)), currency: "Fibt", description: "S1 test payout", expiry: hex(600) });
const pay = await payAndWait("platform", inv.invoice_address);
const status = await rpc("worker", "get_invoice", { payment_hash: pay.hash });
out.payment = { ...pay, fee: pay.fee ? fmtCkb(pay.fee) : null, workerInvoiceStatus: status.status };
logLine("payment", JSON.stringify(out.payment));

writeFileSync(new URL("./result.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
