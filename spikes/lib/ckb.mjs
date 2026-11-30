// PREP-WEEK SPIKE CODE (2026-11-30). Not product code.
//
// CKB testnet helpers: a lock script's address (CCC, borrowed from ckbolt-web's node_modules for the spike only),
// its on-chain capacity (CKB indexer RPC get_cells_capacity on the public testnet RPC), and the faucet claim
// (faucet-api.nervos.org /claim_events, as ckbolt-hub/deploy/scripts/lib/faucets.ts calls it).

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { ccc } = require("../../../ckbolt-web/node_modules/@ckb-ccc/core");

export const CKB_RPC = "https://testnet.ckbapp.dev/";
const FAUCET = "https://faucet-api.nervos.org/claim_events";

export function addressOf(lock) {
  return ccc.Address.fromScript(
    ccc.Script.from({ codeHash: lock.code_hash, hashType: lock.hash_type, args: lock.args }),
    new ccc.ClientPublicTestnet(),
  ).toString();
}

export async function capacityOf(lock) {
  const res = await fetch(CKB_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "get_cells_capacity",
      params: [{ script: lock, script_type: "lock" }],
    }),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message);
  return BigInt(json.result?.capacity ?? "0x0");
}

export async function claimFaucet(address, wholeCkb) {
  const res = await fetch(FAUCET, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ claim_event: { address_hash: address, amount: String(wholeCkb) } }),
  });
  return { status: res.status, body: (await res.text()).slice(0, 400) };
}
