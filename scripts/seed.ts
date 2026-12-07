#!/usr/bin/env tsx
/**
 * Seeds the demo: a requester ("Demo Lab") whose Fiber node is the local requester fnn node, one project per task type
 * from the server-side sample datasets, each funded for real over Fiber (the requester node pays the platform's
 * invoice on CKB testnet). Writes demo.json next to the database so /api/demo/login can sign judges in as the demo requester.
 *
 *   npx tsx scripts/seed.ts [--price 0.5] [--sample pairwise|pets]
 *
 * Run again to add a sample that was not installed the first time: the demo requester in demo.json is reused, and
 * a sample that already has a project is skipped.
 *
 * Needs the platform and requester fnn nodes (node scripts/local-nodes.mjs start). The app's engine credits the funding
 * when it runs; this script also checks the invoices itself, so it works without the app running.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createContext } from "../server/context";
import { readEnv } from "../server/env";
import { createAccount, getAccount, newSession, registerNode } from "../server/services/accounts";
import { createProject, getProject, startFunding } from "../server/services/projects";
import { listSamples, loadSample, sampleItems } from "../server/services/samples";
import { watchFundings } from "../server/engine/jobs";
import { parseCkb, formatCkb } from "../server/domain/money";
import { demoFile, stateDir } from "../server/uploads";
import { loadEnvFiles } from "./lib/env";
import { TestNode } from "./lib/fnn-node";

loadEnvFiles();
process.env.TASKFIBER_QUIET_LOGS ??= "1";

async function main(): Promise<void> {


  const sampleArg = process.argv.indexOf("--sample");
  const onlySample = sampleArg > 0 ? process.argv[sampleArg + 1] : null;
  const priceArg = process.argv.indexOf("--price");
  const price = parseCkb(priceArg > 0 ? process.argv[priceArg + 1]! : "0.5")!;
  const requesterNode = new TestNode(process.env.SEED_REQUESTER_RPC ?? "http://127.0.0.1:8347");

  const ctx = createContext(readEnv());
  type Demo = { requesterId: string; requesterToken: string; projects: { id: string; title: string; funded: string; sample: string }[] };
  const previous: Demo | null = existsSync(demoFile()) ? (JSON.parse(readFileSync(demoFile(), "utf8")) as Demo) : null;
  const existing = previous && getAccount(ctx, previous.requesterId);
  const account = existing ?? createAccount(ctx, "Demo Lab").account;
  const token = existing ? newSession(ctx, account.id) : null;
  await registerNode(ctx, account.id, { nodeId: await requesterNode.nodeId(), kind: "external" });
  console.log(`requester ${account.id}${existing ? " (reused)" : ""} (node at ${requesterNode.url})`);

  const projects = existing ? [...previous!.projects] : [];
  for (const s of listSamples()) {
    if (onlySample && s.name !== onlySample) continue;
    if (projects.some((p) => p.sample === s.name)) {
      console.log(`sample ${s.name}: already seeded`);
      continue;
    }
    const sample = loadSample(s.name);
    const project = createProject(ctx, account.id, {
      title: sample.title,
      taskType: sample.taskType,
      labelSet: sample.labelSet,
      instructions: sample.instructions ?? "",
      price,
      items: sampleItems(s.name),
    });
    const funding = await startFunding(ctx, account.id, project.id);
    const paid = await requesterNode.pay(funding.invoice);
    if (paid.status !== "Success") throw new Error(`funding ${project.id} failed: ${paid.error}`);
    for (let i = 0; i < 50 && getProject(ctx, project.id).status !== "active"; i++) {
      await watchFundings(ctx);
      await new Promise((r) => setTimeout(r, 300));
    }
    console.log(`project ${project.id} "${project.title}": ${s.items} items (${s.gold} gold), funded ${formatCkb(funding.amount)} CKB over Fiber`);
    projects.push({ id: project.id, title: project.title, funded: formatCkb(funding.amount), sample: s.name });
  }

  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(demoFile(), JSON.stringify({ requesterId: account.id, requesterToken: token ?? previous?.requesterToken, projects }, null, 2) + "\n");
  console.log(`wrote ${demoFile()} (demo requester login: /api/demo/login)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
