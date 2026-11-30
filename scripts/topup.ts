#!/usr/bin/env tsx
/**
 * Tops up a project from the demo requester's fnn node (the spike requester node), over Fiber: the platform makes a
 * funding invoice and that node pays it. For demos whose budget ran out.
 *
 *   npx tsx scripts/topup.ts <projectId> <amountCkb>
 */
import { createContext } from "../server/context";
import { readEnv } from "../server/env";
import { watchFundings } from "../server/engine/jobs";
import { parseCkb, formatCkb } from "../server/domain/money";
import { escrow, getProject, startFunding } from "../server/services/projects";
import { loadEnvFiles } from "./lib/env";
import { TestNode } from "./lib/fnn-node";

loadEnvFiles();
process.env.TASKFIBER_QUIET_LOGS ??= "1";

async function main(): Promise<void> {
  const [projectId, amountText] = process.argv.slice(2);
  const amount = amountText ? parseCkb(amountText) : null;
  if (!projectId || !amount) throw new Error("usage: npx tsx scripts/topup.ts <projectId> <amountCkb>");
  const ctx = createContext(readEnv());
  const project = getProject(ctx, projectId);
  const f = await startFunding(ctx, project.requesterId, projectId, amount);
  const paid = await new TestNode(process.env.SEED_REQUESTER_RPC ?? "http://127.0.0.1:8347").pay(f.invoice);
  if (paid.status !== "Success") throw new Error(`payment failed: ${paid.error}`);
  for (let i = 0; i < 30; i++) {
    await watchFundings(ctx);
    if (escrow(ctx, projectId).funded >= amount) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(`${project.title}: topped up ${formatCkb(amount)} CKB over Fiber; available ${formatCkb(escrow(ctx, projectId).available)} CKB`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
