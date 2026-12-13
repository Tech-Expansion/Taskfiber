import { describe, expect, it } from "vitest";
import { one } from "~/server/db/db";
import { RUSD_AUTO_ACCEPT, RUSD_TESTNET_SCRIPT } from "~/server/domain/assets";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { sendGrants, sendTransfers, watchChannels, watchFundings } from "~/server/engine/jobs";
import { createAccount, registerNode } from "~/server/services/accounts";
import { RUSD_CHANNEL_CKB, requestChannel, requestGrant, setupView, workerRef } from "~/server/services/nodes";
import { budgetEstimate, createProject, startFunding } from "~/server/services/projects";
import { attachInvoice, earnings, getTransfer, invoiceRequests } from "~/server/services/transfers";
import { publicStats, workerProjects } from "~/server/services/views";
import { collectWebhookEvents, recentDeliveries, setWebhook } from "~/server/services/webhooks";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { goldOf, pairwiseItems, world, type TestWorld } from "./helpers";

/**
 * Projects priced and paid in RUSD (server/domain/assets.ts): the funding invoice, every payout and the refund are in
 * RUSD, over RUSD channels. A worker's RUSD channel is opened by the platform and accepted by the node with no RUSD (its
 * CKB reserve only); a requester's is opened by the requester's own node with its RUSD.
 */

const RUSD = 100_000_000n;
const LOCK = (args: string) => ({ codeHash: "0x" + "1".repeat(64), hashType: "type" as const, args });

function rusdProject(w: TestWorld, opts: { active?: boolean } = {}) {
  const { account } = createAccount(w.ctx, "Stable Lab");
  const project = createProject(w.ctx, account.id, {
    title: "Rate answers in RUSD",
    taskType: "pairwise",
    instructions: "Pick the better answer.",
    price: RUSD / 10n,
    currency: "RUSD",
    items: pairwiseItems(40, 40),
  });
  if (opts.active !== false) {
    w.ctx.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(project.id);
    w.ctx.db.prepare("INSERT INTO ledger (project_id, kind, amount, ref, created_at) VALUES (?, 'funding', ?, ?, 0)").run(project.id, (100n * RUSD).toString(), `f-${project.id}`);
  }
  return { requester: account, project };
}

async function node(w: TestWorld, name: string, kind: "browser" | "external", args: string | null) {
  const { account } = createAccount(w.ctx, name);
  const nodeId = (kind === "browser" ? "02" : "03") + (args ?? "0xfe").replace(/^0x/, "").padStart(64, "0");
  await registerNode(w.ctx, account.id, { nodeId, kind, fundingLock: args ? LOCK(args) : null });
  w.payments.connected.add(nodeId);
  return { account, nodeId, address: args ? `ckt-fake-${args.replace(/^0x/, "")}` : null };
}

function qualify(w: TestWorld, accountId: string, projectId: string) {
  const q = startQualification(w.ctx, accountId, projectId);
  const r = submitQualification(w.ctx, accountId, projectId, Object.fromEntries(q.items.map((i) => [i.id, goldOf(w, i.id)!])));
  expect(r.passed).toBe(true);
}

function passBatch(w: TestWorld, accountId: string, projectId: string) {
  const batch = requestBatch(w.ctx, accountId, projectId);
  const result = submitBatch(w.ctx, accountId, batch.id, batch.items.map((i) => ({ itemId: i.id, value: goldOf(w, i.id) ?? "A", ms: 4_000 })));
  expect(result.status).toBe("passed");
  return result.payout!;
}

describe("an RUSD project", () => {
  it("is funded with an RUSD invoice and shows its currency to workers", async () => {
    const w = world(61);
    const { requester, project } = rusdProject(w, { active: false });
    expect(project.currency).toBe("RUSD");
    const funding = await startFunding(w.ctx, requester.id, project.id);
    expect(funding).toMatchObject({ currency: "RUSD", amount: budgetEstimate(w.ctx, project).total });
    const hash = one<{ payment_hash: string }>(w.ctx.db, "SELECT payment_hash FROM fundings WHERE id = ?", funding.id)!.payment_hash;
    expect(w.payments.platformInvoices.get(hash)?.currency).toBe("RUSD");
    w.payments.markPlatformInvoicePaid(hash);
    await watchFundings(w.ctx);

    const { account } = createAccount(w.ctx, "Ana");
    expect(workerProjects(w.ctx, account.id).find((p) => p.id === project.id)).toMatchObject({ currency: "RUSD", price: RUSD / 10n });
  });

  it("refuses a CKB project's invoice currency for its payout, and pays an RUSD invoice over an RUSD channel only", async () => {
    const w = world(62);
    const { project } = rusdProject(w);
    const { account, nodeId } = await node(w, "Bo", "external", null);
    qualify(w, account.id, project.id);
    const payout = passBatch(w, account.id, project.id);
    expect(getTransfer(w.ctx, payout.id).currency).toBe("RUSD");
    // The node is told to make an RUSD invoice: amount, currency and RUSD's type script.
    expect(invoiceRequests(w.ctx, account.id)).toEqual([
      expect.objectContaining({ transferId: payout.id, amount: payout.amount, currency: "RUSD", udtTypeScript: RUSD_TESTNET_SCRIPT }),
    ]);
    await expect(attachInvoice(w.ctx, account.id, payout.id, w.payments.payeeInvoice(nodeId, payout.amount))).rejects.toThrow(/must be in RUSD/);
    await expect(attachInvoice(w.ctx, account.id, payout.id, w.payments.payeeInvoice(nodeId, payout.amount, 3_600_000, true, null))).rejects.toThrow(/must be in RUSD/);
    await attachInvoice(w.ctx, account.id, payout.id, w.payments.payeeInvoice(nodeId, payout.amount, 3_600_000, true, "RUSD"));

    // A CKB channel with plenty in it does not carry RUSD: the payout waits for an RUSD channel.
    const ckbChannel = await w.payments.openChannel({ peer: nodeId, amount: 500n * CKB, currency: "CKB" });
    w.payments.readyChannel(ckbChannel.temporaryChannelId, 100n * CKB);
    await sendTransfers(w.ctx);
    expect(getTransfer(w.ctx, payout.id)).toMatchObject({ status: "ready", attempts: 0, lastError: "waiting for an RUSD channel with enough capacity" });

    const rusdChannel = await w.payments.openChannel({ peer: nodeId, amount: 100n * RUSD, currency: "RUSD" });
    w.payments.readyChannel(rusdChannel.temporaryChannelId, 0n);
    w.advance(10_000);
    await sendTransfers(w.ctx);
    expect(getTransfer(w.ctx, payout.id)).toMatchObject({ status: "paid", attempts: 1 });
    expect(earnings(w.ctx, account.id)).toEqual({
      paid: 0n,
      pending: 0n,
      payouts: 0,
      byCurrency: { RUSD: { paid: payout.amount, pending: 0n, payouts: 1 } },
    });
    expect(publicStats(w.ctx)).toMatchObject({ ckbPaid: 0n, rusdPaid: payout.amount, payoutsPaid: 1 });
  });

  it("says the currency in webhook events", async () => {
    const w = world(63);
    const { project } = rusdProject(w);
    const { account, nodeId } = await node(w, "Cy", "external", null);
    setWebhook(w.ctx, account.id, "https://hooks.example.com/tf");
    qualify(w, account.id, project.id);
    const payout = passBatch(w, account.id, project.id);
    await attachInvoice(w.ctx, account.id, payout.id, w.payments.payeeInvoice(nodeId, payout.amount, 3_600_000, true, "RUSD"));
    collectWebhookEvents(w.ctx);
    const sent = recentDeliveries(w.ctx, account.id).find((d) => d.type === "payout.invoice_requested")!;
    expect(JSON.parse(sent.payload).data).toMatchObject({ transferId: payout.id, amount: payout.amount.toString(), currency: "RUSD" });
  });
});

describe("a worker's RUSD payout channel", () => {
  it("grants a browser node CKB for the reserve, then the platform opens it with RUSD and the node accepts it by itself", async () => {
    const w = world(64);
    const { project } = rusdProject(w);
    const { account, nodeId, address } = await node(w, "Di", "browser", "0x0a0b");
    // Before qualifying in an RUSD project there is no RUSD channel to ask for, even for a worker qualified elsewhere.
    await expect(requestChannel(w.ctx, account.id, "worker", workerRef("RUSD"), { currency: "RUSD" })).rejects.toThrow(/project paid in RUSD/);
    qualify(w, account.id, project.id);

    let view = await setupView(w.ctx, account.id, "worker", "worker", "RUSD");
    expect(view).toMatchObject({ currency: "RUSD", grantNeeded: true, grant: null, selfOpen: null, channel: { status: "none" } });
    const grant = await requestGrant(w.ctx, account.id, "worker", "worker", { currency: "RUSD" });
    expect(grant.amount).toBe(250n * CKB);
    expect(one<{ ref: string }>(w.ctx.db, "SELECT ref FROM grants WHERE id = ?", grant.id)!.ref).toBe("worker:RUSD");
    // The CKB channel's grant is a separate one.
    expect((await setupView(w.ctx, account.id, "worker", "worker", "CKB")).grant).toBeNull();
    w.chain.autoConfirm = true;
    await sendGrants(w.ctx);
    await sendGrants(w.ctx);
    expect(w.chain.balances.get(address!)).toBe(250n * CKB);

    const opened = await requestChannel(w.ctx, account.id, "worker", "worker", { currency: "RUSD" });
    expect(opened).toMatchObject({ currency: "RUSD", peerShare: 0n, autoAccept: true });
    const listed = w.payments.channelList.find((c) => c.channelId === opened.temporaryChannelId)!;
    expect(listed).toMatchObject({ currency: "RUSD", localBalance: 100n * RUSD });
    expect(one<{ currency: string; ref: string }>(w.ctx.db, "SELECT currency, ref FROM channel_opens WHERE temporary_channel_id = ?", opened.temporaryChannelId)).toEqual({
      currency: "RUSD",
      ref: "worker:RUSD",
    });

    // A ready CKB channel of the node is not this request's channel.
    const ckb = await w.payments.openChannel({ peer: nodeId, amount: 500n * CKB, currency: "CKB" });
    w.payments.readyChannel(ckb.temporaryChannelId, 100n * CKB);
    w.payments.readyChannel(opened.temporaryChannelId, 0n);
    await watchChannels(w.ctx);
    expect(one<{ channel_id: string }>(w.ctx.db, "SELECT channel_id FROM channel_opens WHERE temporary_channel_id = ?", opened.temporaryChannelId)!.channel_id).toBe(
      opened.temporaryChannelId,
    );
    view = await setupView(w.ctx, account.id, "worker", "worker", "RUSD");
    expect(view.channel).toMatchObject({ status: "ready", platformCanSend: 100n * RUSD });
    await expect(requestChannel(w.ctx, account.id, "worker", "worker", { currency: "RUSD" })).rejects.toThrow(/already has an RUSD channel with TaskFiber that is ready/);
  });

  it("asks an fnn node for its CKB reserve only, and says when the platform cannot fund the channel", async () => {
    const w = world(65);
    const { project } = rusdProject(w);
    const { account, address } = await node(w, "Ed", "external", "0x0c0d");
    qualify(w, account.id, project.id);
    await expect(requestGrant(w.ctx, account.id, "worker", "worker", { currency: "RUSD" })).rejects.toThrow(/242 CKB on chain .*plus no RUSD/);
    w.chain.balances.set(address!, RUSD_CHANNEL_CKB - 1n);
    await expect(requestChannel(w.ctx, account.id, "worker", "worker", { currency: "RUSD" })).rejects.toThrow(/needs 242 CKB on chain first .*needs no RUSD/);
    w.chain.balances.set(address!, RUSD_CHANNEL_CKB);
    w.payments.openChannelError = "can not find enough UDT owner cells";
    await expect(requestChannel(w.ctx, account.id, "worker", "worker", { currency: "RUSD" })).rejects.toMatchObject({ status: 503, code: "platform_liquidity" });
    expect(one<{ n: number }>(w.ctx.db, "SELECT COUNT(*) n FROM events WHERE kind = 'channel.platform_cannot_fund'")!.n).toBe(1);
    w.payments.openChannelError = null;
    expect(await requestChannel(w.ctx, account.id, "worker", "worker", { currency: "RUSD" })).toMatchObject({ autoAccept: true });
  });
});

describe("a requester's RUSD channel", () => {
  it("is opened by the requester's node with its RUSD, and counts once the platform's node lists it ready", async () => {
    const w = world(66);
    const { account } = createAccount(w.ctx, "Fi");
    const nodeId = "02" + "0e0f".padStart(64, "0");
    await registerNode(w.ctx, account.id, { nodeId, kind: "browser", fundingLock: LOCK("0x0e0f") });
    w.payments.connected.add(nodeId);
    const project = createProject(w.ctx, account.id, {
      title: "Small RUSD job",
      taskType: "pairwise",
      instructions: "Pick one.",
      price: RUSD / 100n,
      currency: "RUSD",
      items: pairwiseItems(20, 10),
    });
    const budget = budgetEstimate(w.ctx, project).total;
    expect(budget).toBeLessThan(RUSD_AUTO_ACCEPT);

    const view = await setupView(w.ctx, account.id, "requester", project.id);
    // Below 10 RUSD the platform's node would not accept it by itself: the node opens with 10.
    expect(view).toMatchObject({ currency: "RUSD", grantNeeded: true, selfOpen: { share: RUSD_AUTO_ACCEPT, ckbNeeded: RUSD_CHANNEL_CKB, udtTypeScript: RUSD_TESTNET_SCRIPT } });
    expect((await requestGrant(w.ctx, account.id, "requester", project.id)).amount).toBe(250n * CKB);
    await expect(requestChannel(w.ctx, account.id, "requester", project.id)).rejects.toMatchObject({ status: 409, code: "self_open" });

    w.payments.inboundChannel(nodeId, "RUSD", RUSD_AUTO_ACCEPT, true);
    expect((await setupView(w.ctx, account.id, "requester", project.id)).channel.status).toBe("opening");
    w.payments.channelList[0]!.status = "ready";
    expect((await setupView(w.ctx, account.id, "requester", project.id)).channel).toMatchObject({ status: "ready", nodeCanSend: RUSD_AUTO_ACCEPT });
  });
});
