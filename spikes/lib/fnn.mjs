// PREP-WEEK SPIKE CODE (2026-11-30). Not product code.
//
// Higher-level spike helpers on top of rpc.mjs. Method names and params are from the v0.10.1 RPC README
// (crates/fiber-lib/src/rpc/README.md at tag v0.10.1): connect_peer, list_peers, open_channel, list_channels,
// new_invoice, send_payment, get_payment, get_invoice, settle_invoice, cancel_invoice.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { NODES, NODES_DIR, hex, rpc, sleep, waitFor } from "./rpc.mjs";

/** fnn prints "peer id PeerId(Qm...)" at start; local nodes announce no address, so we read it from the log. */
export function peerIdOf(node) {
  const log = readFileSync(join(NODES_DIR, node, "fnn.out.log"), "utf8");
  const m = log.match(/peer id PeerId\((Qm[1-9A-HJ-NP-Za-km-z]+)\)/);
  if (!m) throw new Error(`no peer id in ${node}'s log`);
  return m[1];
}

export const pubkeyOf = async (node) => (await rpc(node, "node_info", null)).pubkey;

export async function ensureConnected(from, to) {
  const toPub = await pubkeyOf(to);
  const peers = (await rpc(from, "list_peers", null)).peers;
  if (peers.some((p) => p.pubkey === toPub)) return toPub;
  await rpc(from, "connect_peer", { address: `/ip4/127.0.0.1/tcp/${NODES[to].p2pPort}/p2p/${peerIdOf(to)}` });
  await waitFor(`${from} connected to ${to}`, async () =>
    (await rpc(from, "list_peers", null)).peers.some((p) => p.pubkey === toPub), { timeoutMs: 60_000, intervalMs: 1_000 });
  return toPub;
}

export async function readyChannel(from, toPub) {
  const { channels } = await rpc(from, "list_channels", { pubkey: toPub });
  return channels.find((c) => c.state?.state_name === "ChannelReady" || c.state?.state_name === "CHANNEL_READY");
}

export const newPreimage = () => "0x" + randomBytes(32).toString("hex");
export const sha256Hex = (preimageHex) => "0x" + createHash("sha256").update(Buffer.from(preimageHex.slice(2), "hex")).digest("hex");

/** Pay an invoice and wait for a final status; returns { status, ms, fee, error }. */
export async function payAndWait(payer, invoice, { timeoutMs = 120_000, extra = {} } = {}) {
  const t0 = performance.now();
  const sent = await rpc(payer, "send_payment", { invoice, ...extra });
  const hash = sent.payment_hash;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const p = await rpc(payer, "get_payment", { payment_hash: hash });
    if (p.status === "Success" || p.status === "Failed") {
      return { hash, status: p.status, ms: Math.round(performance.now() - t0), fee: p.fee, error: p.failed_error ?? null, preimage: p.payment_preimage ?? null };
    }
    if (Date.now() > deadline) return { hash, status: `timeout(${p.status})`, ms: Math.round(performance.now() - t0), fee: p.fee, error: null };
    await sleep(100);
  }
}

export { hex };
