// PREP-WEEK SPIKE CODE (2026-11-30). Not product code.
//
// Minimal fnn JSON-RPC client. Wire format from nervosnetwork/fiber v0.10.1
// crates/fiber-lib/src/rpc/README.md: JSON-RPC 2.0 over HTTP POST, params = [ { ... } ],
// u64/u128 as 0x-hex strings. Cross-checked with ckbolt-hub/docs/research/fiber-node.md section 2.0.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
export const NODES_DIR = join(here, "..", "_nodes");

/** Ports and names of the spike nodes (see setup-nodes.mjs). */
export const NODES = {
  platform: { rpc: "http://127.0.0.1:8327", p2pPort: 8328 },
  worker: { rpc: "http://127.0.0.1:8337", p2pPort: 8338 },
  requester: { rpc: "http://127.0.0.1:8347", p2pPort: 8348 },
};

let nextId = 1;

export async function rpc(node, method, params = {}, { timeoutMs = 30_000 } = {}) {
  const url = NODES[node]?.rpc ?? node;
  const body = { jsonrpc: "2.0", id: nextId++, method, params: params === null ? [] : [params] };
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json();
  if (json.error) {
    const err = new Error(`${method}: ${json.error.message}${json.error.data ? ` (${JSON.stringify(json.error.data)})` : ""}`);
    err.rpcError = json.error;
    throw err;
  }
  return json.result;
}

export const hex = (n) => "0x" + BigInt(n).toString(16);
export const big = (h) => BigInt(h);
export const SHANNONS_PER_CKB = 100_000_000n;
export const ckb = (n) => BigInt(Math.round(Number(n) * 1e8));
export const fmtCkb = (shannons) => (Number(BigInt(shannons)) / 1e8).toFixed(8).replace(/\.?0+$/, "");

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll fn() until it returns a truthy value or the deadline passes. */
export async function waitFor(label, fn, { timeoutMs = 600_000, intervalMs = 3_000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(intervalMs);
  }
  throw new Error(`timed out waiting for ${label}; last: ${last instanceof Error ? last.message : JSON.stringify(last)}`);
}

export function nodeMeta(node) {
  return JSON.parse(readFileSync(join(NODES_DIR, node, "meta.json"), "utf8"));
}

export function logLine(...parts) {
  console.log(new Date().toISOString(), ...parts);
}
