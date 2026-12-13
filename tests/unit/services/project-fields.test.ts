import { describe, expect, it } from "vitest";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { validSettings } from "~/server/domain/details";
import { closeExpiredProjects, watchFundings } from "~/server/engine/jobs";
import { createAccount } from "~/server/services/accounts";
import { createProject, getProject, startFunding } from "~/server/services/projects";
import { workerProject, workerProjects } from "~/server/services/views";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { connectedWorker, goldOf, pairwiseItems, world, type TestWorld } from "./helpers";

const HOUR = 3_600_000;

async function fundedProject(w: TestWorld, extra: Partial<Parameters<typeof createProject>[2]> = {}) {
  const { account } = createAccount(w.ctx, "Lab");
  const project = createProject(w.ctx, account.id, {
    title: "Rate answers",
    taskType: "pairwise",
    instructions: "Pick the better answer.",
    price: CKB,
    items: pairwiseItems(40, 60),
    ...extra,
  });
  const f = await startFunding(w.ctx, account.id, project.id);
  const hash = [...w.payments.platformInvoices.keys()].find((h) => f.invoice.endsWith(h))!;
  w.payments.markPlatformInvoicePaid(hash);
  await watchFundings(w.ctx);
  return { requester: account, project: getProject(w.ctx, project.id) };
}

function qualify(w: TestWorld, accountId: string, projectId: string, wrong = 0, acceptSensitive = false) {
  const q = startQualification(w.ctx, accountId, projectId, { acceptSensitive });
  const answers: Record<string, string> = {};
  q.items.forEach((item, i) => (answers[item.id] = i < wrong ? "B" : goldOf(w, item.id)!));
  return submitQualification(w.ctx, accountId, projectId, answers);
}

function perfect(w: TestWorld, projectId: string, accountId: string) {
  const batch = requestBatch(w.ctx, accountId, projectId);
  const answers = batch.items.map((i) => ({ itemId: i.id, value: goldOf(w, i.id) ?? "A", ms: 4_000 }));
  return submitBatch(w.ctx, accountId, batch.id, answers);
}

describe("project details", () => {
  it("are stored, shown to workers without the internal note, and an unlisted project is reachable only by its link", async () => {
    const w = world(31);
    const { project } = await fundedProject(w, {
      details: { summary: "Rate chatbot answers", category: "ai-evaluation", tags: ["rlhf"], organization: "Open Lab", internalNote: "PO 42", languages: ["English"], visibility: "unlisted" },
    });
    expect(project.details).toMatchObject({ summary: "Rate chatbot answers", organization: "Open Lab", internalNote: "PO 42", visibility: "unlisted" });
    const { account: worker } = createAccount(w.ctx, "Ann");
    expect(workerProjects(w.ctx, worker.id).map((p) => p.id)).not.toContain(project.id);
    const card = workerProject(w.ctx, worker.id, project.id);
    expect(card.details).toMatchObject({ summary: "Rate chatbot answers", languages: ["English"] });
    expect(card.details).not.toHaveProperty("internalNote");
  });

  it("list an unlisted project for a worker who joined it through its link, and for nobody else", async () => {
    const w = world(35);
    const { project } = await fundedProject(w, { details: { visibility: "unlisted" } });
    const { account: joined } = await connectedWorker(w, "Dee");
    const { account: other } = await connectedWorker(w, "Eli");
    startQualification(w.ctx, joined.id, project.id);
    expect(workerProjects(w.ctx, joined.id).map((p) => p.id)).toContain(project.id);
    expect(workerProjects(w.ctx, other.id).map((p) => p.id)).not.toContain(project.id);
  });

  it("make a worker confirm sensitive content before the qualification test", async () => {
    const w = world(32);
    const { project } = await fundedProject(w, { details: { sensitive: true } });
    const { account } = await connectedWorker(w, "Bo");
    expect(() => startQualification(w.ctx, account.id, project.id)).toThrow(/sensitive/i);
    expect(qualify(w, account.id, project.id, 0, true).passed).toBe(true);
  });
});

describe("requester limits", () => {
  it("use the requester's pass mark for the qualification test", async () => {
    const w = world(33);
    const { project } = await fundedProject(w, { settings: validSettings({ qualificationPass: 10 }) });
    const { account } = await connectedWorker(w, "Cy");
    expect(qualify(w, account.id, project.id, 1).passed).toBe(false); // 9 of 10, the requester asked for 10
  });

  it("stop giving batches to a worker at the project's cap", async () => {
    const w = world(34);
    const { project } = await fundedProject(w, { details: { maxBatchesPerWorker: 1 } });
    const { account } = await connectedWorker(w, "Di");
    qualify(w, account.id, project.id);
    perfect(w, project.id, account.id);
    expect(() => requestBatch(w.ctx, account.id, project.id)).toThrow(/1 batch/);
  });

  it("give no new work after the close date, and the engine then closes the project", async () => {
    const w = world(35);
    const { project } = await fundedProject(w, { details: { closesAt: w.ctx.now() + 2 * HOUR } });
    const { account } = await connectedWorker(w, "Ed");
    qualify(w, account.id, project.id);
    await closeExpiredProjects(w.ctx);
    expect(getProject(w.ctx, project.id).status).toBe("active");
    w.advance(2 * HOUR + 1);
    expect(() => requestBatch(w.ctx, account.id, project.id)).toThrow(/closed/);
    await closeExpiredProjects(w.ctx);
    expect(getProject(w.ctx, project.id).status).toBe("closing");
  });
});
