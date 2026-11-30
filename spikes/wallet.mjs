// PREP-WEEK SPIKE CODE (2026-11-30). Not product code.
//
// A plain testnet wallet for the spikes (key in spikes/_nodes/wallet.json, git-ignored). It claims CKB from the
// testnet faucet and sends exact amounts to the spike nodes' funding addresses, so we can measure how little
// on-chain CKB a new worker node needs.
//
//   node wallet.mjs info                      address and balance of the wallet and of each node
//   node wallet.mjs claim [10000|100000]      faucet claim to the wallet
//   node wallet.mjs send <node> <ckb>         transfer from the wallet to a node's funding address
//
// CCC API (Transaction.from, completeInputsByCapacity, completeFeeBy, sendTransaction) as used by
// ckbolt-web/components/app/ckb-wallet and fiber-browser funding.

import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NODES, NODES_DIR, fmtCkb, rpc } from "./lib/rpc.mjs";
import { addressOf, capacityOf, claimFaucet } from "./lib/ckb.mjs";

const require = createRequire(import.meta.url);
const { ccc } = require("../../ckbolt-web/node_modules/@ckb-ccc/core");

const walletPath = join(NODES_DIR, "wallet.json");
if (!existsSync(walletPath)) writeFileSync(walletPath, JSON.stringify({ privateKey: "0x" + randomBytes(32).toString("hex") }));
const { privateKey } = JSON.parse(readFileSync(walletPath, "utf8"));

const client = new ccc.ClientPublicTestnet();
const signer = new ccc.SignerCkbPrivateKey(client, privateKey);

async function walletLock() {
  const { script } = await signer.getRecommendedAddressObj();
  return { code_hash: script.codeHash, hash_type: script.hashType, args: script.args };
}

async function nodeLock(name) {
  return (await rpc(name, "node_info", null)).default_funding_lock_script;
}

const [cmd, a1, a2] = process.argv.slice(2);

if (cmd === "info") {
  const wl = await walletLock();
  console.log(`wallet   ${addressOf(wl)}  ${fmtCkb(await capacityOf(wl))} CKB`);
  for (const name of Object.keys(NODES)) {
    try {
      const lock = await nodeLock(name);
      console.log(`${name.padEnd(8)} ${addressOf(lock)}  ${fmtCkb(await capacityOf(lock))} CKB`);
    } catch (e) {
      console.log(`${name.padEnd(8)} (node not reachable: ${e.message})`);
    }
  }
} else if (cmd === "claim") {
  const address = addressOf(await walletLock());
  console.log(address, await claimFaucet(address, a1 ?? "100000"));
} else if (cmd === "send") {
  const lock = await nodeLock(a1);
  const tx = ccc.Transaction.from({
    outputs: [{ lock: { codeHash: lock.code_hash, hashType: lock.hash_type, args: lock.args }, capacity: ccc.fixedPointFrom(a2) }],
  });
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1000);
  const hash = await signer.sendTransaction(tx);
  console.log(`sent ${a2} CKB to ${a1} (${addressOf(lock)}): ${hash}`);
} else {
  console.log("usage: node wallet.mjs info | claim [amount] | send <node> <ckb>");
}
// CCC's public client keeps a connection open; exit explicitly.
process.exit(0);
