#!/usr/bin/env node
/**
 * What an agent's fnn node holds, in one look: the node, whether it is connected to TaskFiber's node, its channels with
 * what each side can spend (CKB or RUSD), and its funding address on chain (CKB and RUSD, from a public testnet RPC).
 *
 *   node scripts/e2e/agent-status.mjs [--fnn http://127.0.0.1:18337] [--site https://taskfiber.texlabs.org]
 *
 * Read-only: it sends nothing and opens or closes nothing.
 */
import { ccc } from "@ckb-ccc/core";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const fnnUrl = arg("fnn", "http://127.0.0.1:18337");
const site = arg("site", "https://taskfiber.texlabs.org");
const ckbRpc = arg("ckb", "https://testnet.ckb.dev/rpc");
const RUSD = {
  code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
  hash_type: "type",
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
};

async function rpc(url, method, params) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result;
}
const amount = (hex) => (Number(BigInt(hex)) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 8 });
const udtAmount = (data) => BigInt("0x" + data.slice(2, 34).match(/../g).reverse().join(""));
const currencyOf = (script) => (!script ? "CKB" : script.args === RUSD.args ? "RUSD" : `UDT ${script.args.slice(0, 10)}…`);

const info = await rpc(fnnUrl, "node_info", []);
let platformId = null;
try {
  platformId = (await (await fetch(new URL("/api/platform", site))).json()).nodeId ?? null;
} catch {
  // The site is optional for this report.
}
const peers = (await rpc(fnnUrl, "list_peers", [{}])).peers;
console.log(`Node        ${info.pubkey} (fnn ${info.version})`);
console.log(`TaskFiber   ${platformId ? (peers.some((p) => p.pubkey === platformId) ? "connected" : "NOT connected (is the tunnel running?)") : "unknown (site not reachable)"}; ${peers.length} peer(s)`);

const channels = (await rpc(fnnUrl, "list_channels", [{}])).channels;
console.log(`\nChannels    ${channels.length === 0 ? "none" : ""}`);
for (const c of channels) {
  const who = c.pubkey === platformId ? "TaskFiber" : `${c.pubkey.slice(0, 12)}…`;
  console.log(
    `  ${currencyOf(c.funding_udt_type_script).padEnd(5)} ${c.state.state_name.padEnd(16)} with ${who.padEnd(10)} yours ${amount(c.local_balance).padStart(12)}   theirs ${amount(c.remote_balance).padStart(12)}`,
  );
}
const totals = {};
for (const c of channels.filter((c) => c.state.state_name === "ChannelReady")) {
  const k = currencyOf(c.funding_udt_type_script);
  totals[k] = (totals[k] ?? 0n) + BigInt(c.local_balance);
}
for (const [k, v] of Object.entries(totals)) console.log(`  = ${amount("0x" + v.toString(16))} ${k} yours in ready channels (earned pay is here)`);

const lock = info.default_funding_lock_script;
const plain = await rpc(ckbRpc, "get_cells_capacity", [{ script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"] } }]);
let rusd = 0n;
let cursor = null;
do {
  const page = await rpc(ckbRpc, "get_cells", [{ script: lock, script_type: "lock", filter: { script: RUSD } }, "asc", "0x64", cursor]);
  for (const cell of page.objects) rusd += udtAmount(cell.output_data);
  cursor = page.objects.length === 100 ? page.last_cursor : null;
} while (cursor);
const address = ccc.Address.fromScript(ccc.Script.from({ codeHash: lock.code_hash, hashType: lock.hash_type, args: lock.args }), new ccc.ClientPublicTestnet()).toString();
console.log(`\nOn chain    ${amount(plain.capacity)} CKB, ${amount("0x" + rusd.toString(16))} RUSD`);
console.log(`Address     ${address}`);
console.log(`Explorer    https://testnet.explorer.nervos.org/address/${address}`);
console.log(`\n"yours" is what this node can spend now; its channel reserve comes back too when the channel closes.`);
