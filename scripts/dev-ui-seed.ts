#!/usr/bin/env tsx
/**
 * Fills a throwaway database for working on the pages without fnn (PAYMENTS_DRIVER=fake). Nothing touches a network:
 * every payment is the fake node's.
 *
 * What it makes:
 * - two requesters ("Demo Lab" and "Open Lab") with funded projects from the server-side samples;
 * - workers who qualified, labelled batches and were paid;
 * - one random clicker who was blocked;
 * - "Mai", a worker to look at the pages as: qualified on one project, two paid batches;
 * - "Stable Lab" with a project priced in RUSD, on which Mai passed one batch, paid over an RUSD channel.
 *
 * It writes demo.json (so /api/demo/login opens Demo Lab) and prints Mai's session token for the tf_session cookie.
 *
 *   DATABASE_PATH=../taskfiber-ui-state/taskfiber.db npx tsx scripts/dev-ui-seed.ts
 *   PAYMENTS_DRIVER=fake DATABASE_PATH=../taskfiber-ui-state/taskfiber.db DEMO_LOGIN=true INSECURE_COOKIES=1 npm run dev
 *
 * The database must be new (delete the folder to start again) and outside the repository (LESSONS N7).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { createContext } from "../server/context";
import { one } from "../server/db/db";
import { readEnv } from "../server/env";
import { FakePayments } from "../server/payments/fake-payments";
import { createAccount, registerNode } from "../server/services/accounts";
import { createProject, startFunding } from "../server/services/projects";
import { listSamples, loadSample, sampleItems } from "../server/services/samples";
import { attachInvoice, invoiceRequests } from "../server/services/transfers";
import { requestBatch, startQualification, submitBatch, submitQualification } from "../server/services/work";
import { sendTransfers, watchFundings } from "../server/engine/jobs";
import { parseCkb } from "../server/domain/money";
import { demoFile } from "../server/uploads";

const dbPath = process.env.DATABASE_PATH;
if (!dbPath) throw new Error("Set DATABASE_PATH to a file outside the repository.");
if (!relative(resolve("."), resolve(dbPath)).startsWith("..")) throw new Error("DATABASE_PATH must be outside the repository (LESSONS N7).");
if (existsSync(dbPath)) throw new Error(`${dbPath} exists: delete its folder to seed again.`);
mkdirSync(dirname(dbPath), { recursive: true });

const ctx = createContext(readEnv({ ...process.env, PAYMENTS_DRIVER: "fake" }));
const fake = ctx.payments as FakePayments;
const goldOf = (itemId: string) => one<{ gold_answer: string | null }>(ctx.db, "SELECT gold_answer FROM items WHERE id = ?", itemId)!.gold_answer;
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)]!;

let nodeCounter = 0;
async function nodeFor(accountId: string): Promise<string> {
  const nodeId = "02" + (0xa0 + ++nodeCounter).toString(16).padStart(64, "0");
  await registerNode(ctx, accountId, { nodeId, kind: "external" });
  fake.connected.add(nodeId);
  const { temporaryChannelId } = await fake.openChannel({ peer: nodeId, amount: 500n * 10n ** 8n, currency: "CKB" });
  fake.readyChannel(temporaryChannelId, 100n * 10n ** 8n);
  return nodeId;
}

async function fund(requesterId: string, projectId: string): Promise<void> {
  const f = await startFunding(ctx, requesterId, projectId);
  const hash = [...fake.platformInvoices.keys()].find((h) => f.invoice.endsWith(h))!;
  fake.markPlatformInvoicePaid(hash);
  await watchFundings(ctx);
}

function qualify(accountId: string, projectId: string, labels: readonly string[], wrong: number) {
  const q = startQualification(ctx, accountId, projectId, { acceptSensitive: true });
  const answers: Record<string, string> = {};
  q.items.forEach((item, i) => {
    const gold = goldOf(item.id)!;
    answers[item.id] = i < wrong ? (labels.find((l) => l !== gold) ?? gold) : gold;
  });
  return submitQualification(ctx, accountId, projectId, answers);
}

async function labelBatch(accountId: string, nodeId: string, projectId: string, labels: readonly string[], opts: { goldWrong?: number; ms?: number } = {}) {
  const batch = requestBatch(ctx, accountId, projectId);
  let goldSeen = 0;
  const answers = batch.items.map((item) => {
    const gold = goldOf(item.id);
    const value = gold !== null ? (goldSeen++ < (opts.goldWrong ?? 0) ? (labels.find((l) => l !== gold) ?? gold) : gold) : pick(labels);
    return { itemId: item.id, value, ms: opts.ms ?? 3_000 + Math.floor(Math.random() * 6_000) };
  });
  const result = submitBatch(ctx, accountId, batch.id, answers);
  for (const r of invoiceRequests(ctx, accountId)) await attachInvoice(ctx, accountId, r.transferId, fake.payeeInvoice(nodeId, r.amount, 3_600_000, true, r.currency));
  await sendTransfers(ctx);
  return result;
}

async function main(): Promise<void> {
  const samples = listSamples();
  if (samples.length === 0) throw new Error("No samples in data/samples.");

  const demo = createAccount(ctx, "Demo Lab");
  const open = createAccount(ctx, "Open Lab");
  const projects: { id: string; title: string; labels: string[]; requester: string }[] = [];
  for (const [i, s] of samples.entries()) {
    for (const owner of i === 0 ? [demo, open] : [demo]) {
      const sample = loadSample(s.name);
      const p = createProject(ctx, owner.account.id, {
        title: owner === open ? "Which answer is better?" : sample.title,
        taskType: sample.taskType,
        labelSet: sample.labelSet,
        instructions: sample.instructions ?? "",
        price: parseCkb(owner === open ? "0.2" : "0.5")!,
        items: sampleItems(s.name),
        details: { summary: owner === open ? "Compare two chatbot answers and pick the more helpful one." : "", organization: owner === open ? "Open Lab" : "Demo Lab" },
      });
      await fund(owner.account.id, p.id);
      projects.push({ id: p.id, title: p.title, labels: p.labelSet, requester: owner.account.name });
    }
  }

  // Workers: two careful ones, one weaker one, a random clicker, and Mai.
  const first = projects[0]!;
  for (const [name, wrong, batches] of [["Ana", 0, 2], ["Bo", 1, 1], ["Cy", 2, 1]] as const) {
    const { account } = createAccount(ctx, name);
    const nodeId = await nodeFor(account.id);
    for (const p of projects.slice(0, 2)) {
      if (!qualify(account.id, p.id, p.labels, wrong).passed) continue;
      for (let b = 0; b < batches; b++) await labelBatch(account.id, nodeId, p.id, p.labels);
    }
  }
  const clicker = createAccount(ctx, "Clicker");
  const clickerNode = await nodeFor(clicker.account.id);
  if (qualify(clicker.account.id, first.id, first.labels, 2).passed) await labelBatch(clicker.account.id, clickerNode, first.id, first.labels, { goldWrong: 1, ms: 300 });

  // Mai works on a project the others left alone, so it still has items for her.
  const mais = projects[projects.length - 1]!;
  const mai = createAccount(ctx, "Mai");
  const maiNode = await nodeFor(mai.account.id);
  qualify(mai.account.id, mais.id, mais.labels, 1);
  await labelBatch(mai.account.id, maiNode, mais.id, mais.labels);
  await labelBatch(mai.account.id, maiNode, mais.id, mais.labels);

  // An RUSD project (server/domain/assets.ts): Mai gets an RUSD channel (the platform opens it, her node adds no RUSD).
  const stable = createAccount(ctx, "Stable Lab");
  const firstSample = loadSample(samples[0]!.name);
  const rusdProject = createProject(ctx, stable.account.id, {
    title: "Rate answers, paid in RUSD",
    taskType: firstSample.taskType,
    labelSet: firstSample.labelSet,
    instructions: firstSample.instructions ?? "",
    price: parseCkb("0.05")!,
    currency: "RUSD",
    items: sampleItems(samples[0]!.name),
    details: { summary: "Same task, priced in a dollar stablecoin.", organization: "Stable Lab" },
  });
  await fund(stable.account.id, rusdProject.id);
  projects.push({ id: rusdProject.id, title: rusdProject.title, labels: rusdProject.labelSet, requester: "Stable Lab" });
  const rusdChannel = await fake.openChannel({ peer: maiNode, amount: 100n * 10n ** 8n, currency: "RUSD" });
  fake.readyChannel(rusdChannel.temporaryChannelId, 0n);
  qualify(mai.account.id, rusdProject.id, rusdProject.labelSet, 0);
  await labelBatch(mai.account.id, maiNode, rusdProject.id, rusdProject.labelSet);

  writeFileSync(demoFile(), JSON.stringify({ requesterId: demo.account.id, requesterToken: demo.token, projects: projects.filter((p) => p.requester === "Demo Lab").map((p) => ({ id: p.id, title: p.title, funded: "", sample: "" })) }, null, 2) + "\n");
  for (const p of projects) console.log(`project ${p.id} "${p.title}" (${p.requester})`);
  console.log(`\nwrote ${demoFile()}: /api/demo/login opens Demo Lab`);
  console.log(`Mai (worker) session token: ${mai.token}`);
  console.log(`Open Lab (requester) session token: ${open.token}`);
  console.log(`Stable Lab (RUSD requester) session token: ${stable.token}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
