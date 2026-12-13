import { describe, expect, it } from "vitest";
import { all, one } from "~/server/db/db";
import { SHANNONS_PER_CKB as CKB, labelsCost } from "~/server/domain/money";
import { closeProjects, expireBatches, sendGrants, sendTransfers, tick, voidUncollectedPayouts, watchChannels, watchFundings } from "~/server/engine/jobs";
import { createAccount, registerNode } from "~/server/services/accounts";
import { requestChannel, requestGrant, setupView } from "~/server/services/nodes";
import { closeProject, escrow, getProject, resolveReview, startFunding } from "~/server/services/projects";
import { dashboard, releasedResults, resultsCsv, reviewQueue } from "~/server/services/results";
import { attachInvoice, earnings, getTransfer, invoiceRequests } from "~/server/services/transfers";
import { requestBatch, standing, startQualification, submitBatch, submitQualification, type BatchView } from "~/server/services/work";
import { connectedWorker, goldOf, requesterWithProject, world, type TestWorld } from "./helpers";

async function fund(w: TestWorld, requesterId: string, projectId: string, amount?: bigint) {
  const f = await startFunding(w.ctx, requesterId, projectId, amount);
  const hash = [...w.payments.platformInvoices.keys()].find((h) => f.invoice.endsWith(h))!;
  w.payments.markPlatformInvoicePaid(hash);
  await watchFundings(w.ctx);
  return f;
}

function qualify(w: TestWorld, accountId: string, projectId: string, wrong = 0) {
  const q = startQualification(w.ctx, accountId, projectId);
  const answers: Record<string, string> = {};
  q.items.forEach((item, i) => (answers[item.id] = i < wrong ? "B" : goldOf(w, item.id)!));
  return submitQualification(w.ctx, accountId, projectId, answers);
}

/** Answers a batch: gold items right (or wrong for the first `goldWrong`), real items with `real(itemIndex)`. */
function answer(w: TestWorld, batch: BatchView, opts: { goldWrong?: number; real?: (seq: number) => string; ms?: number } = {}) {
  let goldSeen = 0;
  return batch.items.map((item) => {
    const gold = goldOf(w, item.id);
    let value: string;
    if (gold !== null) value = goldSeen++ < (opts.goldWrong ?? 0) ? (gold === "A" ? "B" : "A") : gold;
    else {
      const prompt = (item.payload as { prompt?: string }).prompt;
      value = opts.real ? opts.real(prompt ? Number(prompt.split(" ")[1]) : 0) : "A";
    }
    return { itemId: item.id, value, ms: opts.ms ?? 4_000 };
  });
}

async function payAll(w: TestWorld, accountId: string, nodeId: string) {
  for (const r of invoiceRequests(w.ctx, accountId)) {
    await attachInvoice(w.ctx, accountId, r.transferId, w.payments.payeeInvoice(nodeId, r.amount));
  }
  await sendTransfers(w.ctx);
}

describe("end-to-end flow with the fake Fiber node", () => {
  it("funds, qualifies, pays a batch, releases only paid results, and refunds the rest", async () => {
    const w = world();
    const { requester, project } = requesterWithProject(w, { gold: 40, real: 40 });
    expect(getProject(w.ctx, project.id).status).toBe("funding");

    // Funding: the platform invoice for the estimate (40 items × 1.4 × 1 CKB + 10% + 12% = 69.0 CKB).
    const f = await fund(w, requester.id, project.id);
    expect(f.amount).toBe(6_899_200_000n);
    expect(getProject(w.ctx, project.id).status).toBe("active");
    expect(escrow(w.ctx, project.id).available).toBe(f.amount);

    // A worker qualifies with 10/10: high trust.
    const { account: worker, nodeId } = await connectedWorker(w, "Ana");
    expect(qualify(w, worker.id, project.id)).toMatchObject({ passed: true, correct: 10, tier: "high" });

    // First batch: 18 real + 2 gold, the worst case reserved.
    const batch = requestBatch(w.ctx, worker.id, project.id);
    expect(batch.items).toHaveLength(20);
    expect(escrow(w.ctx, project.id).reserved).toBe(labelsCost(20, CKB, 1200).total);
    // Asking again returns the same open batch.
    expect(requestBatch(w.ctx, worker.id, project.id).id).toBe(batch.id);

    const result = submitBatch(w.ctx, worker.id, batch.id, answer(w, batch));
    expect(result).toMatchObject({ status: "passed", goldCorrect: 2, blocked: false, tier: "high" });
    expect(result.payout?.amount).toBe(20n * CKB);

    // Nothing is released before the payout is paid.
    expect(releasedResults(w.ctx, project.id)).toHaveLength(0);
    expect(dashboard(w.ctx, project.id).counts.released).toBe(0);

    // The worker's node makes the invoice; the engine pays it.
    const [request] = invoiceRequests(w.ctx, worker.id);
    expect(request).toMatchObject({ kind: "payout", amount: 20n * CKB });
    await payAll(w, worker.id, nodeId);
    const paid = getTransfer(w.ctx, result.payout!.id);
    expect(paid.status).toBe("paid");
    expect(paid.preimage).toMatch(/^[0-9a-f]{64}$/);
    expect(earnings(w.ctx, worker.id)).toEqual({ paid: 20n * CKB, pending: 0n, payouts: 1, byCurrency: { CKB: { paid: 20n * CKB, pending: 0n, payouts: 1 } } });

    // Escrow: reward + 12% fee spent, the reservation released.
    const e = escrow(w.ctx, project.id);
    expect(e.rewards).toBe(20n * CKB);
    expect(e.fees).toBe(240_000_000n);
    expect(e.reserved).toBe(0n);

    // Released: the items this high-trust worker finalized alone (the audited ones wait for a second worker).
    const released = releasedResults(w.ctx, project.id);
    const d = dashboard(w.ctx, project.id);
    expect(released.length).toBe(d.counts.final);
    expect(released.length).toBeGreaterThan(5);
    expect(released.every((r) => r.agreement === "1 high-trust" && r.finalLabel === "A")).toBe(true);
    expect(resultsCsv(project, released).split("\n")[0]).toBe("item,prompt,responseA,responseB,final_label,agreement,confidence,factual_error,raw_labels");

    // Close: no open batch, so the unspent budget becomes one refund to the requester's node.
    const { nodeId: requesterNode } = await (async () => {
      const nodeId = "03" + "ab".repeat(32);
      await registerNode(w.ctx, requester.id, { nodeId, kind: "external" });
      w.payments.connected.add(nodeId);
      const { temporaryChannelId } = await w.payments.openChannel({ peer: nodeId, amount: 1_000n * CKB, currency: "CKB" });
      w.payments.readyChannel(temporaryChannelId);
      return { nodeId };
    })();
    closeProject(w.ctx, requester.id, project.id);
    closeProjects(w.ctx);
    const [refund] = invoiceRequests(w.ctx, requester.id);
    expect(refund).toMatchObject({ kind: "refund", amount: f.amount - 20n * CKB - 240_000_000n });
    await payAll(w, requester.id, requesterNode);
    expect(escrow(w.ctx, project.id).available).toBe(0n);
    closeProjects(w.ctx);
    expect(getProject(w.ctx, project.id).status).toBe("closed");
  });

  it("blocks a random clicker and pays nothing for the failed batch", async () => {
    const w = world(7);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account: clicker } = await connectedWorker(w, "Clicker");
    // 8/10: medium trust, the weakest pass.
    expect(qualify(w, clicker.id, project.id, 2)).toMatchObject({ passed: true, correct: 8, tier: "medium" });
    const batch = requestBatch(w.ctx, clicker.id, project.id);
    const r = submitBatch(w.ctx, clicker.id, batch.id, answer(w, batch, { goldWrong: 1, ms: 300 }));
    // 9/12 = 75%: blocked, not paid, budget released.
    expect(r).toMatchObject({ status: "failed", failure: "low_accuracy", blocked: true, payout: null });
    // Too fast, and the same answer everywhere: both signals for the admin.
    expect(r.flags).toEqual(["too_fast", "repeated"]);
    expect(standing(w.ctx, clicker.id, project.id).status).toBe("blocked");
    expect(escrow(w.ctx, project.id).reserved).toBe(0n);
    expect(() => requestBatch(w.ctx, clicker.id, project.id)).toThrow(/blocked/);
    // Its labels never count.
    expect(one<{ n: number }>(w.ctx.db, "SELECT COUNT(*) n FROM labels WHERE valid = 1")!.n).toBe(0);
  });

  it("does not pay a gold miss of a high-trust worker, without blocking", async () => {
    const w = world(8);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account } = await connectedWorker(w, "Bo");
    qualify(w, account.id, project.id);
    const batch = requestBatch(w.ctx, account.id, project.id);
    const r = submitBatch(w.ctx, account.id, batch.id, answer(w, batch, { goldWrong: 1 }));
    expect(r).toMatchObject({ status: "failed", failure: "gold_miss", blocked: false });
    // The items go back to the queue for others; this worker never sees them again.
    const next = requestBatch(w.ctx, account.id, project.id);
    expect(next.items.some((i) => batch.items.some((b) => b.id === i.id))).toBe(false);
  });

  it("refuses a second submit of the same batch", async () => {
    const w = world(9);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account } = await connectedWorker(w, "Cy");
    qualify(w, account.id, project.id);
    const batch = requestBatch(w.ctx, account.id, project.id);
    const answers = answer(w, batch);
    submitBatch(w.ctx, account.id, batch.id, answers);
    expect(() => submitBatch(w.ctx, account.id, batch.id, answers)).toThrow(/already submitted/);
    expect(all(w.ctx.db, "SELECT id FROM transfers WHERE kind = 'payout'")).toHaveLength(1);
  });

  it("retries a failed payment with backoff and never pays twice", async () => {
    const w = world(10);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account, nodeId } = await connectedWorker(w, "Di");
    qualify(w, account.id, project.id);
    const batch = requestBatch(w.ctx, account.id, project.id);
    const { payout } = submitBatch(w.ctx, account.id, batch.id, answer(w, batch));
    w.payments.failNext = 2;
    await payAll(w, account.id, nodeId);
    let t = getTransfer(w.ctx, payout!.id);
    expect(t).toMatchObject({ status: "ready", attempts: 1, lastError: "fake: payment failed" });
    // Not due yet: nothing happens.
    await sendTransfers(w.ctx);
    expect(getTransfer(w.ctx, payout!.id).attempts).toBe(1);
    w.advance(5_000);
    await sendTransfers(w.ctx);
    expect(getTransfer(w.ctx, payout!.id)).toMatchObject({ status: "ready", attempts: 2 });
    w.advance(30_000);
    await sendTransfers(w.ctx);
    t = getTransfer(w.ctx, payout!.id);
    expect(t).toMatchObject({ status: "paid", attempts: 3 });
    expect([...w.payments.payments.values()].filter((p) => p.state === "Success")).toHaveLength(1);
  });

  it("waits while the worker's node is offline, then pays", async () => {
    const w = world(11);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account, nodeId } = await connectedWorker(w, "Ed");
    qualify(w, account.id, project.id);
    const batch = requestBatch(w.ctx, account.id, project.id);
    const { payout } = submitBatch(w.ctx, account.id, batch.id, answer(w, batch));
    w.payments.connected.delete(nodeId);
    await payAll(w, account.id, nodeId);
    expect(getTransfer(w.ctx, payout!.id)).toMatchObject({ status: "ready", attempts: 0, lastError: "the payee's node is offline" });
    w.payments.connected.add(nodeId);
    w.advance(10_000);
    await sendTransfers(w.ctx);
    expect(getTransfer(w.ctx, payout!.id).status).toBe("paid");
  });

  it("pays a batch passed before the worker had a node or a channel, once the channel is ready", async () => {
    const w = world(12);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account } = createAccount(w.ctx, "Fay");
    qualify(w, account.id, project.id);
    const batch = requestBatch(w.ctx, account.id, project.id);
    const { payout } = submitBatch(w.ctx, account.id, batch.id, answer(w, batch));
    // No node yet: the payout waits for an invoice, and the engine leaves it alone.
    await sendTransfers(w.ctx);
    expect(getTransfer(w.ctx, payout!.id)).toMatchObject({ status: "awaiting_invoice", attempts: 0 });
    expect(earnings(w.ctx, account.id).pending).toBe(payout!.amount);

    // Minutes later the worker starts the node: it registers, connects and answers the invoice request, but its channel
    // is still being set up. No payment is tried, so no retry backoff builds up.
    w.advance(5 * 60_000);
    const nodeId = "02" + "f".repeat(64);
    await registerNode(w.ctx, account.id, { nodeId, kind: "external" });
    w.payments.connected.add(nodeId);
    await payAll(w, account.id, nodeId);
    expect(getTransfer(w.ctx, payout!.id)).toMatchObject({ status: "ready", attempts: 0, lastError: "waiting for a CKB channel with enough capacity" });

    // The channel becomes ready: the next check, within 10 s, pays.
    const { temporaryChannelId } = await w.payments.openChannel({ peer: nodeId, amount: 500n * CKB, currency: "CKB" });
    w.payments.readyChannel(temporaryChannelId, 100n * CKB);
    w.advance(10_000);
    await sendTransfers(w.ctx);
    expect(getTransfer(w.ctx, payout!.id)).toMatchObject({ status: "paid", attempts: 1 });
    expect(earnings(w.ctx, account.id)).toMatchObject({ paid: payout!.amount, pending: 0n, payouts: 1 });
  });

  it("checks the payee's invoice before accepting it", async () => {
    const w = world(12);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account, nodeId } = await connectedWorker(w, "Fe");
    qualify(w, account.id, project.id);
    const batch = requestBatch(w.ctx, account.id, project.id);
    const { payout } = submitBatch(w.ctx, account.id, batch.id, answer(w, batch));
    await expect(attachInvoice(w.ctx, account.id, payout!.id, w.payments.payeeInvoice(nodeId, 1n))).rejects.toThrow(/exactly/);
    await expect(attachInvoice(w.ctx, account.id, payout!.id, w.payments.payeeInvoice("02" + "9".repeat(64), 20n * CKB))).rejects.toThrow(/different node/);
    await expect(attachInvoice(w.ctx, account.id, payout!.id, w.payments.payeeInvoice(nodeId, 20n * CKB, 60_000))).rejects.toThrow(/too soon/);
    await expect(attachInvoice(w.ctx, account.id, payout!.id, "nonsense")).rejects.toThrow(/not a valid/);
    const other = createAccount(w.ctx, "Mallory").account;
    await expect(attachInvoice(w.ctx, other.id, payout!.id, w.payments.payeeInvoice(nodeId, 20n * CKB))).rejects.toThrow(/not yours/);
  });

  it("stops issuing batches when the budget runs out, and resumes after a top-up", async () => {
    const w = world(13);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id, 10n * CKB); // 8 items' worth at 1.12 CKB
    const { account } = await connectedWorker(w, "Gil");
    qualify(w, account.id, project.id);
    const small = requestBatch(w.ctx, account.id, project.id);
    expect(small.items).toHaveLength(8);
    submitBatch(w.ctx, account.id, small.id, answer(w, small));
    expect(() => requestBatch(w.ctx, account.id, project.id)).toThrow(/budget is used up/);
    await fund(w, requester.id, project.id, 100n * CKB);
    expect(requestBatch(w.ctx, account.id, project.id).items).toHaveLength(20);
  });

  it("voids a payout nobody collects in 24 hours and requeues its items", async () => {
    const w = world(17);
    const { requester, project } = requesterWithProject(w, { gold: 40, real: 10 });
    await fund(w, requester.id, project.id);
    const { account } = await connectedWorker(w, "Gone");
    qualify(w, account.id, project.id, 2); // medium trust: every item wants a second label
    const batch = requestBatch(w.ctx, account.id, project.id);
    const { payout } = submitBatch(w.ctx, account.id, batch.id, answer(w, batch));
    expect(escrow(w.ctx, project.id).reserved).toBeGreaterThan(0n);
    w.advance(23 * 3_600_000);
    voidUncollectedPayouts(w.ctx);
    expect(getTransfer(w.ctx, payout!.id).status).toBe("awaiting_invoice");
    w.advance(2 * 3_600_000);
    voidUncollectedPayouts(w.ctx);
    expect(getTransfer(w.ctx, payout!.id)).toMatchObject({ status: "failed", lastError: "voided: not collected within 24 hours" });
    expect(escrow(w.ctx, project.id).reserved).toBe(0n);
    // The items want a first label again, from someone else.
    const { account: other } = await connectedWorker(w, "Next");
    qualify(w, other.id, project.id);
    const next = requestBatch(w.ctx, other.id, project.id);
    expect(next.items.filter((i) => goldOf(w, i.id) === null)).toHaveLength(10);
  });

  it("expires an unanswered batch and returns its budget", async () => {
    const w = world(14);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account } = await connectedWorker(w, "Hu");
    qualify(w, account.id, project.id);
    const batch = requestBatch(w.ctx, account.id, project.id);
    w.advance(31 * 60_000);
    expireBatches(w.ctx);
    expect(escrow(w.ctx, project.id).reserved).toBe(0n);
    expect(() => submitBatch(w.ctx, account.id, batch.id, answer(w, batch))).toThrow(/expired/);
  });

  it("finalizes by agreement, tiebreak and needs-review across workers", async () => {
    const w = world(15);
    // Medium-trust workers (8/10): every first label needs a second; disagreements need a third.
    const { requester, project } = requesterWithProject(w, { gold: 60, real: 6 });
    await fund(w, requester.id, project.id, 1_000n * CKB);
    const workers = [];
    for (const name of ["W1", "W2", "W3"]) {
      const wk = await connectedWorker(w, name);
      expect(qualify(w, wk.account.id, project.id, 2).tier).toBe("medium");
      workers.push(wk);
    }
    // Item seq 40..45 are real items 0..5. W1 answers A everywhere; W2 agrees on 0–1, says B on 2–5;
    // W3 (tiebreak on 2–5) says A on 2–3 (A wins 2/3) and… only A or B exist, so needs-review cannot happen with 2 labels.
    const plan = [
      { wk: workers[0]!, real: () => "A" },
      { wk: workers[1]!, real: (i: number) => (i < 2 ? "A" : "B") },
      { wk: workers[2]!, real: (i: number) => (i < 4 ? "A" : "B") },
    ];
    for (const { wk, real } of plan) {
      const b = requestBatch(w.ctx, wk.account.id, project.id);
      submitBatch(w.ctx, wk.account.id, b.id, answer(w, b, { real }));
      await payAll(w, wk.account.id, wk.nodeId);
    }
    const rows = releasedResults(w.ctx, project.id, { full: true });
    const byReal = new Map(rows.map((r) => [Number((r.payload as { prompt: string }).prompt.split(" ")[1]), r]));
    expect(byReal.get(0)).toMatchObject({ finalLabel: "A", agreement: "2/2" });
    expect(byReal.get(2)).toMatchObject({ finalLabel: "A", agreement: "2/3 tiebreak" });
    expect(byReal.get(5)).toMatchObject({ finalLabel: "B", agreement: "2/3 tiebreak" });
    expect(byReal.get(5)!.labels!.map((l) => l.worker)).toEqual(["worker-1", "worker-2", "worker-3"]);
  });

  it("marks needs-review when three labels differ, and lets the requester decide", async () => {
    const w = world(16);
    const { account: requester } = createAccount(w.ctx, "Lab");
    const { createProject } = await import("~/server/services/projects");
    const items = [
      ...Array.from({ length: 60 }, (_, i) => ({ payload: { image: `/g/${i}.jpg` }, goldAnswer: "cat" })),
      { payload: { image: "/r/0.jpg" } },
    ];
    const project = createProject(w.ctx, requester.id, { title: "Pets", taskType: "image", instructions: "Label", price: CKB, items });
    await fund(w, requester.id, project.id, 500n * CKB);
    const answers = ["cat", "dog", "other"];
    for (let i = 0; i < 3; i++) {
      const wk = await connectedWorker(w, `P${i}`);
      qualify(w, wk.account.id, project.id, 2);
      const b = requestBatch(w.ctx, wk.account.id, project.id);
      submitBatch(w.ctx, wk.account.id, b.id, answer(w, b, { real: () => answers[i]! }));
      await payAll(w, wk.account.id, wk.nodeId);
    }
    const [item] = reviewQueue(w.ctx, project.id);
    expect(item).toMatchObject({ state: "needs_review", agreement: "needs review", finalLabel: null });
    resolveReview(w.ctx, requester.id, item!.itemId, "dog");
    expect(releasedResults(w.ctx, project.id)[0]).toMatchObject({ state: "final", finalLabel: "dog", agreement: "requester review" });
  });

  it("delivers paid labels still waiting for a second worker when the project closes", async () => {
    const w = world(17);
    const { requester, project } = requesterWithProject(w, { gold: 40, real: 40 });
    await fund(w, requester.id, project.id);
    const { account: worker, nodeId } = await connectedWorker(w, "Mia");
    // 8/10: medium trust, so each of the worker's labels waits for a second worker, who never comes.
    qualify(w, worker.id, project.id, 2);
    const b = requestBatch(w.ctx, worker.id, project.id);
    submitBatch(w.ctx, worker.id, b.id, answer(w, b));
    await payAll(w, worker.id, nodeId);
    expect(releasedResults(w.ctx, project.id)).toHaveLength(0);

    closeProject(w.ctx, requester.id, project.id);
    closeProjects(w.ctx);
    const rows = releasedResults(w.ctx, project.id);
    expect(rows).toHaveLength(18);
    // 10/12 checks right: the worker's accuracy is the confidence.
    expect(rows.every((r) => r.state === "final" && r.finalLabel === "A" && r.agreement === "1 label, unconfirmed" && r.confidence === 0.8333)).toBe(true);
    // Items nobody labelled have nothing to deliver.
    expect(dashboard(w.ctx, project.id).counts.open).toBe(22);
  });

  it("sends two labels that disagree to the requester's review when the project closes", async () => {
    const w = world(18);
    const { requester, project } = requesterWithProject(w, { gold: 40, real: 40 });
    await fund(w, requester.id, project.id);
    // Two medium workers: the second gets the first one's 18 items and disagrees on items 0–3.
    const plan = [
      { wk: await connectedWorker(w, "Noa"), real: () => "A" },
      { wk: await connectedWorker(w, "Ola"), real: (i: number) => (i < 4 ? "B" : "A") },
    ];
    for (const { wk, real } of plan) {
      qualify(w, wk.account.id, project.id, 2);
      const b = requestBatch(w.ctx, wk.account.id, project.id);
      submitBatch(w.ctx, wk.account.id, b.id, answer(w, b, { real }));
      await payAll(w, wk.account.id, wk.nodeId);
    }
    expect(releasedResults(w.ctx, project.id)).toHaveLength(14);

    closeProject(w.ctx, requester.id, project.id);
    closeProjects(w.ctx);
    const review = reviewQueue(w.ctx, project.id);
    expect(review.map((r) => Number((r.payload as { prompt: string }).prompt.split(" ")[1]))).toEqual([0, 1, 2, 3]);
    expect(review.every((r) => r.agreement === "needs review" && r.labels!.length === 2)).toBe(true);
    expect(releasedResults(w.ctx, project.id)).toHaveLength(18);
  });
});

describe("node setup with the fake chain and node", () => {
  it("grants a qualified worker, opens the channel, and marks it ready", async () => {
    const w = world(20);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account } = createAccount(w.ctx, "Ivy");
    const nodeId = "02" + "c".repeat(64);
    await registerNode(w.ctx, account.id, {
      nodeId,
      kind: "browser",
      fundingLock: { codeHash: "0x" + "1".repeat(64), hashType: "type", args: "0xabcdef" },
    });
    await expect(requestGrant(w.ctx, account.id, "worker", "worker")).rejects.toThrow(/qualification/);
    qualify(w, account.id, project.id);
    const g = await requestGrant(w.ctx, account.id, "worker", "worker");
    expect(g).toMatchObject({ status: "queued", amount: 170n * CKB });
    expect((await requestGrant(w.ctx, account.id, "worker", "worker")).id).toBe(g.id);
    await sendGrants(w.ctx);
    expect(w.chain.sent).toHaveLength(1);
    w.chain.confirmAll();
    await sendGrants(w.ctx);
    let view = await setupView(w.ctx, account.id, "worker", "worker");
    expect(view.grant?.status).toBe("confirmed");
    expect(view.channel.status).toBe("none");

    await expect(requestChannel(w.ctx, account.id, "worker", "worker")).rejects.toThrow(/not connected/);
    w.payments.connected.add(nodeId);
    const { temporaryChannelId, peerShare } = await requestChannel(w.ctx, account.id, "worker", "worker");
    expect(peerShare).toBe(100n * CKB);
    // Asking again while the accept is pending answers the same channel.
    expect((await requestChannel(w.ctx, account.id, "worker", "worker")).temporaryChannelId).toBe(temporaryChannelId);
    w.payments.readyChannel(temporaryChannelId, peerShare);
    await watchChannels(w.ctx);
    view = await setupView(w.ctx, account.id, "worker", "worker");
    expect(view.channel.status).toBe("ready");
    expect(view.channel.platformCanSend).toBe(500n * CKB);
    await expect(requestChannel(w.ctx, account.id, "worker", "worker")).rejects.toThrow(/already has a CKB channel with TaskFiber that is ready/);
    // While the channel is usable, asking again returns the same grant.
    expect((await requestGrant(w.ctx, account.id, "worker", "worker")).id).toBe(g.id);

    // Cash-out: the channel closes and its share leaves the node. A refill grant is allowed, then a new channel.
    await w.payments.abandonChannel(view.channel.channelId!);
    w.chain.balances.set("ckt-fake-abcdef", 0n);
    const refill = await requestGrant(w.ctx, account.id, "worker", "worker");
    expect(refill.id).not.toBe(g.id);
    expect(refill.status).toBe("queued");
    await sendGrants(w.ctx);
    w.chain.confirmAll();
    await sendGrants(w.ctx);
    expect((await setupView(w.ctx, account.id, "worker", "worker")).grant?.status).toBe("confirmed");
    await expect(requestChannel(w.ctx, account.id, "worker", "worker")).resolves.toMatchObject({ peerShare: 100n * CKB });
  });

  it("gives up on a channel whose funding the platform aborted within a minute, not ten, so the node can ask again", async () => {
    // Seen on 2026-12-02: two channels opened at once; the second's funding found no spendable cell (the first's
    // change was not confirmed yet), fnn closed it with FUNDING_ABORTED, and the requester waited 10 minutes.
    const w = world(23);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account } = createAccount(w.ctx, "Jo");
    const nodeId = "02" + "e".repeat(64);
    await registerNode(w.ctx, account.id, { nodeId, kind: "browser", fundingLock: { codeHash: "0x" + "1".repeat(64), hashType: "type", args: "0xabcdee" } });
    qualify(w, account.id, project.id);
    w.payments.connected.add(nodeId);
    w.chain.autoConfirm = true;
    await requestGrant(w.ctx, account.id, "worker", "worker");
    await sendGrants(w.ctx);
    await sendGrants(w.ctx);
    const first = await requestChannel(w.ctx, account.id, "worker", "worker");

    // fnn drops the aborted channel from its list.
    await w.payments.abandonChannel(first.temporaryChannelId);
    w.advance(30_000);
    await watchChannels(w.ctx);
    expect((await requestChannel(w.ctx, account.id, "worker", "worker")).temporaryChannelId).toBe(first.temporaryChannelId);

    await w.payments.abandonChannel(first.temporaryChannelId);
    w.advance(31_000);
    await watchChannels(w.ctx);
    expect(all(w.ctx.db, "SELECT * FROM events WHERE kind = 'channel.aborted'")).toHaveLength(1);
    const second = await requestChannel(w.ctx, account.id, "worker", "worker");
    expect(second.temporaryChannelId).not.toBe(first.temporaryChannelId);
  });

  it("still waits for a node that has not accepted yet", async () => {
    const w = world(24);
    const { requester, project } = requesterWithProject(w);
    await fund(w, requester.id, project.id);
    const { account } = createAccount(w.ctx, "Kai");
    const nodeId = "02" + "f".repeat(64);
    await registerNode(w.ctx, account.id, { nodeId, kind: "browser", fundingLock: { codeHash: "0x" + "1".repeat(64), hashType: "type", args: "0xabcdef01" } });
    qualify(w, account.id, project.id);
    w.payments.connected.add(nodeId);
    w.chain.autoConfirm = true;
    await requestGrant(w.ctx, account.id, "worker", "worker");
    await sendGrants(w.ctx);
    await sendGrants(w.ctx);
    const first = await requestChannel(w.ctx, account.id, "worker", "worker");
    w.advance(5 * 60_000);
    await watchChannels(w.ctx);
    expect((await requestChannel(w.ctx, account.id, "worker", "worker")).temporaryChannelId).toBe(first.temporaryChannelId);
    expect(all(w.ctx.db, "SELECT * FROM events WHERE kind IN ('channel.aborted', 'channel.not_accepted')")).toHaveLength(0);
  });

  it("sets up a channel sized to a top-up once the first funding channel is spent", async () => {
    const w = world(22);
    const { requester, project } = requesterWithProject(w);
    const nodeId = "03" + "d".repeat(64);
    await registerNode(w.ctx, requester.id, { nodeId, kind: "browser", fundingLock: { codeHash: "0x" + "2".repeat(64), hashType: "type", args: "0x0102" } });
    w.payments.connected.add(nodeId);
    w.chain.autoConfirm = true;

    // First funding: grant, channel; afterwards the channel can pay only 1 CKB more.
    await requestGrant(w.ctx, requester.id, "requester", project.id);
    await sendGrants(w.ctx);
    await sendGrants(w.ctx);
    const first = await requestChannel(w.ctx, requester.id, "requester", project.id);
    w.payments.readyChannel(first.temporaryChannelId, 1n * CKB);
    await watchChannels(w.ctx);

    // A 50 CKB top-up: its own ref, not "ready" on the spent channel, then its own grant and channel.
    const f = await startFunding(w.ctx, requester.id, project.id, 50n * CKB);
    const ref = `topup:${f.id}`;
    expect((await setupView(w.ctx, requester.id, "requester", ref)).channel.status).toBe("none");
    const g = await requestGrant(w.ctx, requester.id, "requester", ref);
    expect(g.amount).toBe(225n * CKB); // 50 + 175
    await sendGrants(w.ctx);
    await sendGrants(w.ctx);
    const ch = await requestChannel(w.ctx, requester.id, "requester", ref);
    expect(ch.peerShare).toBe(155n * CKB); // 50 + 105
    w.payments.readyChannel(ch.temporaryChannelId, 55n * CKB);
    await watchChannels(w.ctx);
    expect((await setupView(w.ctx, requester.id, "requester", ref)).channel.status).toBe("ready");

    // Someone else's top-up ref is refused.
    const { account: other } = createAccount(w.ctx, "Other");
    await expect(requestGrant(w.ctx, other.id, "requester", ref)).rejects.toThrow(/Only the project's requester/);
  });

  it("the whole tick runs without a funded project", async () => {
    const w = world(21);
    await tick(w.ctx);
    expect(all(w.ctx.db, "SELECT * FROM events WHERE kind = 'engine.job_failed'")).toHaveLength(0);
  });
});
