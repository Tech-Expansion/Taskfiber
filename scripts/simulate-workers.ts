#!/usr/bin/env tsx
/**
 * Simulated workers for the demo (docs/PRD.md A2): bots that qualify and label batches through TaskFiber's services,
 * and are paid for real over Fiber into the local worker fnn node (their invoices are made by that node).
 * - honest bots answer like careful people: right on check items ~97% of the time, the authors' answer on real items
 *   ~90% of the time, a few seconds per item;
 * - the random clicker barely passes the qualification (8/10), then clicks at random, fast: the hidden checks catch
 *   it, usually in its first batch. It goes first in every round so it always gets work.
 * Bots are accounts with is_bot = 1, named "bot · …", so they are never mistaken for people.
 *
 *   npx tsx scripts/simulate-workers.ts [--project <id>] [--honest 3] [--clickers 1] [--batches 1]
 *
 * One round by default, so items are left for people to label.
 *
 * Needs the platform and worker fnn nodes. If the app runs (http://localhost:3200), its engine pays the payouts;
 * otherwise this script runs the engine's jobs itself.
 */
import { createContext } from "../server/context";
import { readEnv } from "../server/env";
import { all, one } from "../server/db/db";
import { createAccount, registerNode } from "../server/services/accounts";
import { listProjects } from "../server/services/projects";
import { loadSample, SAMPLES } from "../server/services/samples";
import { attachInvoice, getTransfer, invoiceRequests } from "../server/services/transfers";
import { requestBatch, standing, startQualification, submitBatch, submitQualification } from "../server/services/work";
import { tick } from "../server/engine/jobs";
import { formatCkb } from "../server/domain/money";
import { loadEnvFiles } from "./lib/env";
import { TestNode } from "./lib/fnn-node";

loadEnvFiles();
process.env.TASKFIBER_QUIET_LOGS ??= "1";

async function main(): Promise<void> {


  const arg = (name: string, fallback: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1]! : fallback;
  };
  const honestCount = Number(arg("honest", "3"));
  const clickerCount = Number(arg("clickers", "1"));
  const batchesPerBot = Number(arg("batches", "1"));
  const onlyProject = arg("project", "");

  const ctx = createContext(readEnv());
  const workerNode = new TestNode(process.env.SIM_WORKER_RPC ?? "http://127.0.0.1:8337");
  const workerNodeId = await workerNode.nodeId();
  const appUrl = process.env.SIM_APP_URL ?? "http://localhost:3200";
  const appRunning = await fetch(`${appUrl}/api/platform`).then((r) => r.ok, () => false);
  console.log(appRunning ? `app at ${appUrl}: its engine pays` : "app not running: this script runs the engine");

  // The authors' answers on real items, by prompt, image or text (simulation only).
  const truth = new Map<string, string>();
  for (const name of Object.keys(SAMPLES)) {
    try {
      for (const item of loadSample(name).items) {
        const p = item.payload as { prompt?: string; image?: string; text?: string };
        const key = p.prompt ?? p.image ?? p.text!;
        const t = item.goldAnswer ?? item.simTruth;
        if (t) truth.set(key, t);
      }
    } catch {
      // sample not installed
    }
  }

  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)]!;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  type Kind = "honest" | "clicker";

  function answerFor(kind: Kind, phase: "qualification" | "batch", itemId: string, labelSet: string[], index = 0): string {
    const item = one<{ payload: string; gold_answer: string | null }>(ctx.db, "SELECT payload, gold_answer FROM items WHERE id = ?", itemId)!;
    const payload = JSON.parse(item.payload) as { prompt?: string; image?: string; text?: string };
    const right = item.gold_answer ?? truth.get(payload.prompt ?? payload.image ?? payload.text ?? "") ?? pick(labelSet);
    const wrong = () => pick(labelSet.filter((l) => l !== right));
    if (kind === "clicker") return phase === "qualification" ? (index < 8 ? right : wrong()) : pick(labelSet);
    const p = item.gold_answer ? 0.97 : 0.9;
    return Math.random() < p ? right : wrong();
  }

  async function payOut(accountId: string): Promise<void> {
    for (const r of invoiceRequests(ctx, accountId)) {
      const inv = await workerNode.invoice(r.amount, r.description);
      await attachInvoice(ctx, accountId, r.transferId, inv.invoice);
      for (let i = 0; i < 120; i++) {
        if (!appRunning) await tick(ctx);
        const t = getTransfer(ctx, r.transferId);
        if (t.status === "paid") {
          console.log(`    paid ${formatCkb(t.amount)} CKB · ${t.paymentHash?.slice(0, 16)}…`);
          break;
        }
        await sleep(500);
      }
    }
  }

  const projects = listProjects(ctx, { status: ["active"] }).filter((p) => !onlyProject || p.id === onlyProject);
  if (projects.length === 0) console.log("no active project: run the seed first");

  for (const project of projects) {
    console.log(`\n${project.title} (${project.id})`);
    // Bots that already work on this project are reused (another round); otherwise new ones are made and qualified.
    const bots: { id: string; name: string; kind: Kind }[] = all<{ id: string; name: string }>(
      ctx.db,
      "SELECT a.id, a.name FROM accounts a JOIN worker_projects wp ON wp.account_id = a.id WHERE a.is_bot = 1 AND wp.project_id = ? ORDER BY a.name LIKE '%clicker%' DESC, a.created_at",
      project.id,
    ).map((b) => ({ ...b, kind: b.name.includes("clicker") ? "clicker" : "honest" }));
    const fresh = bots.length === 0;
    for (let i = 0; fresh && i < honestCount + clickerCount; i++) {
      // Clickers first, so they get a batch while items are left.
      const kind: Kind = i < clickerCount ? "clicker" : "honest";
      const name = kind === "honest" ? `bot · careful ${i - clickerCount + 1}` : `bot · random clicker ${i + 1}`;
      const { account } = createAccount(ctx, name, { bot: true });
      await registerNode(ctx, account.id, { nodeId: workerNodeId, kind: "external" });
      bots.push({ id: account.id, name, kind });
    }
    for (const bot of fresh ? bots : []) {
      const q = startQualification(ctx, bot.id, project.id);
      const answers = Object.fromEntries(q.items.map((it, i) => [it.id, answerFor(bot.kind, "qualification", it.id, project.labelSet, i)]));
      const r = submitQualification(ctx, bot.id, project.id, answers);
      console.log(`  ${bot.name}: qualification ${r.correct}/${r.total} ${r.passed ? `passed (${r.tier} trust)` : "failed"}`);
    }
    for (let round = 0; round < batchesPerBot; round++) {
      for (const bot of bots) {
        if (standing(ctx, bot.id, project.id).status !== "active") continue;
        let batch;
        try {
          batch = requestBatch(ctx, bot.id, project.id);
        } catch (e) {
          console.log(`  ${bot.name}: ${e instanceof Error ? e.message : e}`);
          continue;
        }
        const answers = batch.items.map((it) => ({
          itemId: it.id,
          value: answerFor(bot.kind, "batch", it.id, project.labelSet),
          ms: bot.kind === "clicker" ? 300 + Math.floor(Math.random() * 500) : 3_000 + Math.floor(Math.random() * 6_000),
        }));
        const res = submitBatch(ctx, bot.id, batch.id, answers);
        console.log(
          `  ${bot.name}: batch of ${batch.items.length} ${res.status} (checks ${res.goldCorrect}/${res.goldTotal}, accuracy ${(res.accuracy * 100).toFixed(0)}%${res.blocked ? ", BLOCKED" : ""}${res.flags.length ? `, flags ${res.flags.join("+")}` : ""})`,
        );
        if (res.status === "passed") await payOut(bot.id);
      }
    }
    const counts = all<{ state: string; n: number }>(ctx.db, "SELECT state, COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 0 GROUP BY state", project.id);
    console.log(`  items: ${counts.map((c) => `${c.n} ${c.state}`).join(", ")}`);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
