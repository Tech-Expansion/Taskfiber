#!/usr/bin/env tsx
/**
 * Edge case on CKB testnet: the payee goes offline between making its invoice and being paid.
 * 1. A careful bot (already qualified on an active project) submits a batch; its node (the spike worker fnn) makes the
 *    payout invoice.
 * 2. The worker node is stopped, then the invoice is attached: the engine must wait ("the payee's node is offline")
 *    without burning retries or paying anything.
 * 3. The worker node is started again: the engine must pay the payout by itself.
 * Needs the app running (its engine pays) and the spike nodes.
 *
 *   npx tsx scripts/e2e/edge-offline-payee.ts
 */
import { execFileSync } from "node:child_process";
import { createContext } from "../../server/context";
import { all } from "../../server/db/db";
import { readEnv } from "../../server/env";
import { attachInvoice, getTransfer, invoiceRequests } from "../../server/services/transfers";
import { requestBatch, submitBatch } from "../../server/services/work";
import { loadEnvFiles } from "../lib/env";
import { TestNode } from "../lib/fnn-node";

loadEnvFiles();
process.env.TASKFIBER_QUIET_LOGS ??= "1";

/** stdio "ignore": a started fnn would otherwise inherit the pipe and keep this call waiting. */
const nodes = (cmd: "start" | "stop") => {
  execFileSync("powershell", ["-NoProfile", "-File", "spikes/nodes.ps1", cmd, "worker"], { stdio: "ignore" });
  return `worker node: ${cmd}`;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (m: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${m}`);

async function main(): Promise<void> {
  const ctx = createContext(readEnv());
  const workerNode = new TestNode("http://127.0.0.1:8337");
  const bot = all<{ account_id: string; project_id: string }>(
    ctx.db,
    `SELECT wp.account_id, wp.project_id FROM worker_projects wp JOIN accounts a ON a.id = wp.account_id JOIN projects p ON p.id = wp.project_id
     WHERE a.is_bot = 1 AND a.name LIKE '%careful%' AND wp.status = 'active' AND p.status = 'active'`,
  ).find(() => true);
  if (!bot) throw new Error("no qualified careful bot on an active project: run the seed and the simulator first");
  const gold = (id: string) => all<{ gold_answer: string | null }>(ctx.db, "SELECT gold_answer FROM items WHERE id = ?", id)[0]?.gold_answer;
  const batch = requestBatch(ctx, bot.account_id, bot.project_id);
  const result = submitBatch(ctx, bot.account_id, batch.id, batch.items.map((i) => ({ itemId: i.id, value: gold(i.id) ?? "A", ms: 4_000 })));
  if (!result.payout) throw new Error(`batch failed: ${result.failure}`);
  log(`batch passed, payout ${result.payout.id} of ${result.payout.amount} shannons`);

  const [req] = invoiceRequests(ctx, bot.account_id).filter((r) => r.transferId === result.payout!.id);
  const inv = await workerNode.invoice(req!.amount, req!.description);
  log("invoice made by the worker node; stopping the worker node");
  log(nodes("stop"));
  await attachInvoice(ctx, bot.account_id, req!.transferId, inv.invoice);
  await sleep(20_000);
  const waiting = getTransfer(ctx, req!.transferId);
  log(`after 20 s offline: status=${waiting.status} attempts=${waiting.attempts} lastError=${waiting.lastError}`);
  if (waiting.status === "paid") throw new Error("paid while the payee was offline?");

  log(nodes("start"));
  for (let i = 0; i < 120; i++) {
    const t = getTransfer(ctx, req!.transferId);
    if (t.status === "paid") {
      log(`paid after the worker node came back: attempts=${t.attempts} hash=${t.paymentHash}`);
      process.exit(0);
    }
    await sleep(1_000);
  }
  throw new Error("not paid within 2 minutes of the node coming back");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
