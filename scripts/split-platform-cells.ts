#!/usr/bin/env tsx
/**
 * Gives the platform's Fiber node several plain cells from the grant wallet, so it can fund several channels at once.
 *
 * Why: fnn funds a channel from the cells under its default funding lock, and cannot spend the change of a funding that
 * is not confirmed yet. With one big cell (as the platform node had on 2026-12-02: 1 cell of 8,236 CKB), a second
 * channel opened within the same minute fails ("capacity not enough", FUNDING_ABORTED), whatever the visitor's browser.
 * Each extra cell lets one more channel be funded at the same time.
 *
 *   npx tsx scripts/split-platform-cells.ts [--count 8] [--ckb 700] [--dry-run]
 *
 * Reads FIBER_RPC_URL (the platform node, node_info.default_funding_lock_script) and GRANT_WALLET_PRIVATE_KEY from the
 * environment or .env.local. Testnet only. A worker channel takes 500 CKB of the platform's, a requester's 150 CKB.
 */
import { createContext } from "../server/context";
import { readEnv } from "../server/env";
import { formatCkb, parseCkb } from "../server/domain/money";
import { loadEnvFiles } from "./lib/env";

loadEnvFiles();
process.env.TASKFIBER_QUIET_LOGS ??= "1";

const arg = (name: string, fallback: string) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1]! : fallback);

async function main(): Promise<void> {
  const count = Number(arg("count", "8"));
  const each = parseCkb(arg("ckb", "700"));
  if (each === null || each < parseCkb("200")!) throw new Error("--ckb must be at least 200");
  if (!Number.isInteger(count) || count < 1 || count > 50) throw new Error("--count must be 1..50");
  const rpc = process.env.FIBER_RPC_URL;
  if (!rpc) throw new Error("FIBER_RPC_URL is not set");
  const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "node_info", params: [] }) });
  const lock = ((await res.json()) as { result?: { default_funding_lock_script?: { code_hash: string; hash_type: string; args: string } } }).result?.default_funding_lock_script;
  if (!lock) throw new Error("node_info answered no default_funding_lock_script");
  const ctx = createContext(readEnv());
  const address = await ctx.chain.addressOf({ codeHash: lock.code_hash, hashType: lock.hash_type as "type", args: lock.args });
  const wallet = await ctx.chain.wallet();
  console.log(`platform funding address ${address}`);
  console.log(`grant wallet ${wallet.address}: ${formatCkb(wallet.balance)} CKB; sending ${count} cells of ${formatCkb(each)} CKB`);
  if (process.argv.includes("--dry-run")) return;
  const { txHash } = await ctx.chain.sendGrants(Array.from({ length: count }, () => ({ address, amount: each })));
  console.log(`sent: ${txHash}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(String(e));
    process.exit(1);
  },
);
