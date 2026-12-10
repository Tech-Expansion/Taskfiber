import { describe, expect, it } from "vitest";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { sendTransfers, watchFundings } from "~/server/engine/jobs";
import { projectThroughput, projectWorkers } from "~/server/services/insights";
import { startFunding } from "~/server/services/projects";
import { attachInvoice, invoiceRequests } from "~/server/services/transfers";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { connectedWorker, goldOf, requesterWithProject, world, type TestWorld } from "./helpers";

async function fund(w: TestWorld, requesterId: string, projectId: string) {
  const f = await startFunding(w.ctx, requesterId, projectId);
  w.payments.markPlatformInvoicePaid([...w.payments.platformInvoices.keys()].find((h) => f.invoice.endsWith(h))!);
  await watchFundings(w.ctx);
}

function qualify(w: TestWorld, accountId: string, projectId: string, wrong = 0) {
  const q = startQualification(w.ctx, accountId, projectId);
  const answers: Record<string, string> = {};
  q.items.forEach((item, i) => (answers[item.id] = i < wrong ? "B" : goldOf(w, item.id)!));
  return submitQualification(w.ctx, accountId, projectId, answers);
}

/** Labels one batch: check items right unless `goldWrong`, real items "A". */
function label(w: TestWorld, accountId: string, projectId: string, goldWrong = 0) {
  const batch = requestBatch(w.ctx, accountId, projectId);
  let seen = 0;
  const answers = batch.items.map((item) => {
    const gold = goldOf(w, item.id);
    const value = gold === null ? "A" : seen++ < goldWrong ? (gold === "A" ? "B" : "A") : gold;
    return { itemId: item.id, value, ms: 4_000 };
  });
  return submitBatch(w.ctx, accountId, batch.id, answers);
}

describe("project insights", () => {
  it("lists each worker by a per-project code with their batches, labels and pay, and the paid batches over time", async () => {
    const w = world(3);
    const { requester, project } = requesterWithProject(w, { gold: 40, real: 60 });
    await fund(w, requester.id, project.id);

    // Ana: 10/10, one passed batch, paid for all 20 items at 1 CKB (check items are paid too). Clicker: 8/10, then a
    // failed batch that blocks.
    const ana = await connectedWorker(w, "Ana");
    qualify(w, ana.account.id, project.id);
    expect(label(w, ana.account.id, project.id).status).toBe("passed");
    for (const r of invoiceRequests(w.ctx, ana.account.id)) await attachInvoice(w.ctx, ana.account.id, r.transferId, w.payments.payeeInvoice(ana.nodeId, r.amount));
    await sendTransfers(w.ctx);
    const clicker = await connectedWorker(w, "Clicker");
    qualify(w, clicker.account.id, project.id, 2);
    expect(label(w, clicker.account.id, project.id, 1).blocked).toBe(true);

    const rows = projectWorkers(w.ctx, project.id);
    expect(rows).toHaveLength(2);
    const [first, second] = rows;
    // The active worker comes first.
    expect(first).toMatchObject({ status: "active", tier: "high", qualification: { correct: 10, total: 10 }, batches: { passed: 1, failed: 0, open: 0 }, labels: 18, paid: String(20n * CKB) });
    expect(second).toMatchObject({ status: "blocked", qualification: { correct: 8, total: 10 }, batches: { passed: 0, failed: 1, open: 0 }, labels: 0, paid: "0" });
    expect(first!.code).toMatch(/^W-[0-9A-F]{4}$/);
    // No account id leaves the server.
    expect(JSON.stringify(rows)).not.toContain(ana.account.id);
    // The code is stable for a project and differs on another one.
    expect(projectWorkers(w.ctx, project.id)[0]!.code).toBe(first!.code);
    const other = requesterWithProject(w, { gold: 40, real: 40 });
    await fund(w, other.requester.id, other.project.id);
    qualify(w, ana.account.id, other.project.id);
    expect(projectWorkers(w.ctx, other.project.id)[0]!.code).not.toBe(first!.code);

    // One paid batch of 18 real items; the failed batch is not paid.
    const points = projectThroughput(w.ctx, project.id);
    expect(points).toHaveLength(1);
    expect(points[0]!.labels).toBe(18);
  });
});
