import { beforeAll, describe, expect, it } from "vitest";
import { FakeChain } from "~/server/chain/fake-chain";
import type { AppContext } from "~/server/context";
import { openDb } from "~/server/db/db";
import { SHANNONS_PER_CKB as CKB, formatCkb } from "~/server/domain/money";
import { closeProjects, sendTransfers, watchFundings } from "~/server/engine/jobs";
import { readEnv } from "~/server/env";
import { FiberPayments } from "~/server/payments/fiber-payments";
import { createAccount, registerNode } from "~/server/services/accounts";
import { closeProject, createProject, escrow, getProject, startFunding } from "~/server/services/projects";
import { releasedResults } from "~/server/services/results";
import { attachInvoice, getTransfer, invoiceRequests } from "~/server/services/transfers";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { cryptoRandom } from "~/server/context";
import { one } from "~/server/db/db";
import { TestNode } from "../../scripts/lib/fnn-node";

/**
 * Integration test on CKB testnet with real fnn v0.10.1 nodes, the ones `node scripts/local-nodes.mjs up` sets up. The
 * platform node is TaskFiber's; the local worker and requester nodes play the worker's and the requester's own nodes,
 * over the channels that script opened. Moves a few testnet CKB. Run with `npm run test:testnet`.
 */
const PLATFORM = process.env.TEST_PLATFORM_RPC ?? "http://127.0.0.1:8327";
const workerNode = new TestNode(process.env.TEST_WORKER_RPC ?? "http://127.0.0.1:8337");
const requesterNode = new TestNode(process.env.TEST_REQUESTER_RPC ?? "http://127.0.0.1:8347");
const PRICE = CKB / 10n; // 0.1 CKB per label

let ctx: AppContext;

async function until<T>(label: string, fn: () => Promise<T | null | undefined | false>, timeoutMs = 120_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

beforeAll(() => {
  ctx = {
    db: openDb(":memory:"),
    payments: new FiberPayments(PLATFORM, "testnet"),
    chain: new FakeChain(),
    env: { ...readEnv({}), fiberRpcUrl: PLATFORM },
    now: Date.now,
    random: cryptoRandom,
  };
});

describe("TaskFiber on CKB testnet", () => {
  it("funds a project, pays a verified batch, releases its results and refunds the rest", async () => {
    const t0 = Date.now();
    const info = await ctx.payments.info();
    expect(info.network).toBe("testnet");

    // Requester and its node (the local requester node, which has a channel with the platform).
    const { account: requester } = createAccount(ctx, "Testnet Lab");
    const requesterId = await requesterNode.nodeId();
    await registerNode(ctx, requester.id, { nodeId: requesterId, kind: "external" });
    const items = [
      ...Array.from({ length: 30 }, (_, i) => ({ payload: { prompt: `What is ${i} + 1?`, responseA: `${i + 1}`, responseB: `${i + 2}` }, goldAnswer: "A" })),
      ...Array.from({ length: 20 }, (_, i) => ({ payload: { prompt: `Real prompt ${i}`, responseA: "First answer", responseB: "Second answer" } })),
    ];
    const project = createProject(ctx, requester.id, { title: "Testnet integration", taskType: "pairwise", instructions: "Pick the better answer.", price: PRICE, items });

    // 1. Funding: the requester's node pays the platform's invoice.
    const funding = await startFunding(ctx, requester.id, project.id);
    const paid = await requesterNode.pay(funding.invoice);
    expect(paid.status).toBe("Success");
    await until("funding credited", async () => {
      await watchFundings(ctx);
      return getProject(ctx, project.id).status === "active";
    });
    expect(escrow(ctx, project.id).funded).toBe(funding.amount);
    const tFunded = Date.now();

    // 2. A worker (the local worker node) qualifies and labels a batch.
    const { account: worker } = createAccount(ctx, "Testnet Worker");
    const workerId = await workerNode.nodeId();
    await registerNode(ctx, worker.id, { nodeId: workerId, kind: "external" });
    const q = startQualification(ctx, worker.id, project.id);
    const gold = (id: string) => one<{ gold_answer: string | null }>(ctx.db, "SELECT gold_answer FROM items WHERE id = ?", id)!.gold_answer;
    const answers: Record<string, string> = {};
    for (const item of q.items) answers[item.id] = gold(item.id)!;
    expect(submitQualification(ctx, worker.id, project.id, answers).passed).toBe(true);
    const batch = requestBatch(ctx, worker.id, project.id);
    const result = submitBatch(
      ctx,
      worker.id,
      batch.id,
      batch.items.map((i) => ({ itemId: i.id, value: gold(i.id) ?? "A", ms: 3_000 })),
    );
    expect(result.status).toBe("passed");
    const tSubmitted = Date.now();

    // 3. Payout: the worker's node makes the invoice, the platform pays it over the S1 channel.
    const [req] = invoiceRequests(ctx, worker.id);
    expect(req!.amount).toBe(BigInt(batch.items.length) * PRICE);
    const inv = await workerNode.invoice(req!.amount, req!.description);
    await attachInvoice(ctx, worker.id, req!.transferId, inv.invoice);
    const payout = await until("payout paid", async () => {
      await sendTransfers(ctx);
      const t = getTransfer(ctx, req!.transferId);
      return t.status === "paid" ? t : null;
    });
    const tPaid = Date.now();
    expect(await workerNode.invoiceStatus(inv.paymentHash)).toBe("Paid");
    expect(payout.preimage).toMatch(/^[0-9a-f]{64}$/);

    // 4. Only now are the results released.
    const released = releasedResults(ctx, project.id);
    expect(released.length).toBeGreaterThan(0);

    // 5. Close: the unspent budget goes back to the requester's node.
    closeProject(ctx, requester.id, project.id);
    closeProjects(ctx);
    const [refundReq] = invoiceRequests(ctx, requester.id);
    expect(refundReq!.kind).toBe("refund");
    const refundInv = await requesterNode.invoice(refundReq!.amount, refundReq!.description);
    await attachInvoice(ctx, requester.id, refundReq!.transferId, refundInv.invoice);
    await until("refund paid", async () => {
      await sendTransfers(ctx);
      return getTransfer(ctx, refundReq!.transferId).status === "paid";
    });
    expect(await requesterNode.invoiceStatus(refundInv.paymentHash)).toBe("Paid");
    closeProjects(ctx);
    expect(getProject(ctx, project.id).status).toBe("closed");
    expect(escrow(ctx, project.id).available).toBe(0n);

    console.log(
      JSON.stringify({
        funded: formatCkb(funding.amount),
        payout: formatCkb(payout.amount),
        payoutHash: payout.paymentHash,
        refund: formatCkb(refundReq!.amount),
        released: released.length,
        msToFund: tFunded - t0,
        msSubmitToPaid: tPaid - tSubmitted,
      }),
    );
  });
});
