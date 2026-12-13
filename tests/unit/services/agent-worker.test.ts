import { describe, expect, it } from "vitest";
import { one } from "~/server/db/db";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { sendGrants, watchChannels } from "~/server/engine/jobs";
import { accountForToken, createAccount, registerNode } from "~/server/services/accounts";
import { createApiKey } from "~/server/services/api-keys";
import { requestChannel, requestGrant, setupView } from "~/server/services/nodes";
import { invoiceRequests } from "~/server/services/transfers";
import { collectWebhookEvents, DEFAULT_WEBHOOK_EVENTS, recentDeliveries, setWebhook, webhookView } from "~/server/services/webhooks";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { logEvent } from "~/server/util";
import { goldOf, requesterWithProject, world, type TestWorld } from "./helpers";

/**
 * Workers and AI agents through the API (docs/API.md, "Workers and AI agents"): an fnn node the account runs gets the
 * grant and the payout channel as a browser node does, when registered with its funding lock; payouts and new work
 * arrive by webhook; an API key does all of it.
 */

const LOCK = (args: string) => ({ codeHash: "0x" + "1".repeat(64), hashType: "type" as const, args });

function activeProject(w: TestWorld, opts: { visibility?: "public" | "unlisted" } = {}) {
  const made = requesterWithProject(w);
  w.ctx.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(made.project.id);
  if (opts.visibility) w.ctx.db.prepare("UPDATE projects SET details = json_set(COALESCE(details, '{}'), '$.visibility', ?) WHERE id = ?").run(opts.visibility, made.project.id);
  w.ctx.db.prepare("INSERT INTO ledger (project_id, kind, amount, ref, created_at) VALUES (?, 'funding', ?, ?, 0)").run(made.project.id, (1000n * CKB).toString(), `f-${made.project.id}`);
  return made;
}

/** A worker whose fnn node is connected to the platform, registered with or without its funding lock. */
async function fnnWorker(w: TestWorld, name: string, args: string | null) {
  const { account } = createAccount(w.ctx, name);
  const nodeId = "03" + (args ?? "0xfe").replace(/^0x/, "").padStart(64, "0");
  await registerNode(w.ctx, account.id, { nodeId, kind: "external", fundingLock: args ? LOCK(args) : null });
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
  return { batchId: batch.id, payout: result.payout! };
}

describe("an fnn node as a worker's wallet", () => {
  it("gets no grant: it funds its own share, checked on chain before the platform opens the channel", async () => {
    const w = world(51);
    const { project } = activeProject(w);
    const { account, address } = await fnnWorker(w, "Agent", "0x0c0d");
    qualify(w, account.id, project.id);

    let view = await setupView(w.ctx, account.id, "worker", "worker");
    expect(view).toMatchObject({ connected: true, grantNeeded: false, grant: null, channel: { status: "none" } });
    await expect(requestGrant(w.ctx, account.id, "worker", "worker")).rejects.toThrow(/only to browser nodes.*162 CKB on chain/);
    expect(one(w.ctx.db, "SELECT COUNT(*) n FROM grants")).toEqual({ n: 0 });
    // Its share (100 CKB) plus the change cell and fee must be on chain before the platform opens the channel.
    await expect(requestChannel(w.ctx, account.id, "worker", "worker")).rejects.toThrow(/162 CKB on chain first/);

    w.chain.balances.set(address!, 162n * CKB); // from the faucet
    const { temporaryChannelId, peerShare } = await requestChannel(w.ctx, account.id, "worker", "worker");
    expect(peerShare).toBe(100n * CKB);
    w.payments.readyChannel(temporaryChannelId, peerShare);
    await watchChannels(w.ctx);
    view = await setupView(w.ctx, account.id, "worker", "worker");
    expect(view.channel.status).toBe("ready");
    expect(view.channel.platformCanSend).toBe(500n * CKB);
  });

  it("registered without its funding lock, cannot be checked on chain: fnn's accept says whether it can pay", async () => {
    const w = world(52);
    const { project } = activeProject(w);
    const { account } = await fnnWorker(w, "Agent", null);
    qualify(w, account.id, project.id);

    expect(await setupView(w.ctx, account.id, "worker", "worker")).toMatchObject({ grantNeeded: false, grant: null });
    await expect(requestGrant(w.ctx, account.id, "worker", "worker")).rejects.toThrow(/only to browser nodes/);
    await expect(requestChannel(w.ctx, account.id, "worker", "worker")).resolves.toMatchObject({ peerShare: 100n * CKB });
  });

  it("a browser node still gets its grant, but never through an API key", async () => {
    const w = world(58);
    const { project } = activeProject(w);
    const { account } = createAccount(w.ctx, "Person");
    const nodeId = "03" + "0a0a".padStart(64, "0");
    await expect(registerNode(w.ctx, account.id, { nodeId, kind: "browser", fundingLock: LOCK("0x0a0a") }, { viaApiKey: true })).rejects.toThrow(/registers itself from the site/);
    await registerNode(w.ctx, account.id, { nodeId, kind: "browser", fundingLock: LOCK("0x0a0a") });
    w.payments.connected.add(nodeId);
    qualify(w, account.id, project.id);
    expect((await setupView(w.ctx, account.id, "worker", "worker")).grantNeeded).toBe(true);
    await expect(requestGrant(w.ctx, account.id, "worker", "worker", { viaApiKey: true })).rejects.toThrow(/not for API keys/);
    await expect(requestGrant(w.ctx, account.id, "worker", "worker")).resolves.toMatchObject({ status: "queued", amount: 170n * CKB });
    await sendGrants(w.ctx);
    expect(w.chain.sent.at(-1)).toEqual([{ address: "ckt-fake-0a0a", amount: 170n * CKB }]);
  });

  it("is set up with an API key as with a session: first node, channel, invoice requests", async () => {
    const w = world(53);
    const { project } = activeProject(w);
    const { account } = createAccount(w.ctx, "Agent");
    const { key } = createApiKey(w.ctx, account.id, "my agent");
    expect(accountForToken(w.ctx, key)?.id).toBe(account.id);
    const nodeId = "03" + "0e0f".padStart(64, "0");
    await registerNode(w.ctx, account.id, { nodeId, kind: "external", fundingLock: LOCK("0x0e0f") }, { viaApiKey: true });
    w.payments.connected.add(nodeId);
    qualify(w, account.id, project.id);
    w.chain.balances.set("ckt-fake-0e0f", 170n * CKB);
    const { temporaryChannelId } = await requestChannel(w.ctx, account.id, "worker", "worker");
    w.payments.readyChannel(temporaryChannelId, 100n * CKB);
    await watchChannels(w.ctx);
    const { payout } = passBatch(w, account.id, project.id);
    expect(invoiceRequests(w.ctx, account.id)).toEqual([
      { transferId: payout.id, kind: "payout", amount: payout.amount, currency: "CKB", udtTypeScript: null, description: `TaskFiber payout ${payout.id}` },
    ]);
  });
});

describe("webhooks for workers and AI agents", () => {
  it("asks for the payout's invoice, again when it expired, and says when it is paid", async () => {
    const w = world(54);
    const { project } = activeProject(w);
    const { account } = await fnnWorker(w, "Agent", "0x0101");
    setWebhook(w.ctx, account.id, "https://agent.example.com/hook");
    qualify(w, account.id, project.id);
    const { batchId, payout } = passBatch(w, account.id, project.id);
    logEvent(w.ctx, "info", "payout.invoice_expired", { projectId: project.id, accountId: account.id, ref: payout.id });
    logEvent(w.ctx, "info", "payout.paid", { projectId: project.id, accountId: account.id, ref: payout.id, data: { amount: payout.amount, paymentHash: "0xfeed" } });
    collectWebhookEvents(w.ctx);
    const sent = recentDeliveries(w.ctx, account.id).reverse();
    expect(sent.map((d) => d.type)).toEqual(["payout.invoice_requested", "payout.invoice_requested", "payout.paid"]);
    const want = { transferId: payout.id, amount: payout.amount.toString(), currency: "CKB", batchId };
    expect(JSON.parse(sent[0]!.payload)).toMatchObject({ type: "payout.invoice_requested", projectId: project.id, data: want });
    expect(JSON.parse(sent[2]!.payload).data).toEqual({ ...want, paymentHash: "0xfeed" });
  });

  it("sends work.available only to webhooks that picked it, never to the project's own requester", async () => {
    const w = world(55);
    const { requester, project } = activeProject(w);
    const unlisted = activeProject(w, { visibility: "unlisted" });
    const picker = createAccount(w.ctx, "Picker").account;
    const plain = createAccount(w.ctx, "Plain").account;
    setWebhook(w.ctx, picker.id, "https://a.example.com/hook", ["work.available", "payout.paid"]);
    setWebhook(w.ctx, plain.id, "https://b.example.com/hook");
    setWebhook(w.ctx, requester.id, "https://c.example.com/hook", ["work.available"]);
    logEvent(w.ctx, "info", "funding.paid", { projectId: project.id, ref: "fnd_1", data: { amount: 5n } });
    logEvent(w.ctx, "info", "funding.paid", { projectId: unlisted.project.id, ref: "fnd_2", data: { amount: 5n } });
    collectWebhookEvents(w.ctx);

    const got = recentDeliveries(w.ctx, picker.id);
    expect(got.map((d) => d.type)).toEqual(["work.available"]);
    expect(JSON.parse(got[0]!.payload)).toMatchObject({
      type: "work.available",
      projectId: project.id,
      data: { title: "Rate answers", taskType: "pairwise", labelSet: ["A", "B"], price: String(CKB), itemsLeft: 40, batchSize: 20 },
    });
    expect(recentDeliveries(w.ctx, plain.id)).toEqual([]);
    // The requester picked only work.available: not about its own project, and project.funded was not picked.
    expect(recentDeliveries(w.ctx, requester.id)).toEqual([]);
  });

  it("says nothing of a project with no items left, and nothing twice", async () => {
    const w = world(56);
    const { project } = activeProject(w);
    const picker = createAccount(w.ctx, "Picker").account;
    setWebhook(w.ctx, picker.id, "https://a.example.com/hook", ["work.available"]);
    w.ctx.db.prepare("UPDATE items SET state = 'final' WHERE project_id = ? AND is_gold = 0").run(project.id);
    logEvent(w.ctx, "info", "funding.paid", { projectId: project.id, ref: "fnd_1" });
    collectWebhookEvents(w.ctx);
    expect(recentDeliveries(w.ctx, picker.id)).toEqual([]);
    w.ctx.db.prepare("UPDATE items SET state = 'open' WHERE project_id = ? AND is_gold = 0").run(project.id);
    logEvent(w.ctx, "info", "funding.paid", { projectId: project.id, ref: "fnd_2" });
    collectWebhookEvents(w.ctx);
    collectWebhookEvents(w.ctx);
    expect(recentDeliveries(w.ctx, picker.id).map((d) => d.type)).toEqual(["work.available"]);
  });

  it("keeps the picked events until they are changed; null goes back to the default set", () => {
    const w = world(57);
    const { account } = createAccount(w.ctx, "Agent");
    expect(() => setWebhook(w.ctx, account.id, "https://a.example.com/hook", ["payout.paid", "nope"])).toThrow(/Unknown event: nope/);
    expect(() => setWebhook(w.ctx, account.id, "https://a.example.com/hook", [])).toThrow(/at least one/);
    setWebhook(w.ctx, account.id, "https://a.example.com/hook");
    expect(webhookView(w.ctx, account.id)).toMatchObject({ events: [...DEFAULT_WEBHOOK_EVENTS], eventsPicked: false });
    expect(DEFAULT_WEBHOOK_EVENTS).not.toContain("work.available");
    setWebhook(w.ctx, account.id, "https://a.example.com/hook", ["work.available", "payout.invoice_requested", "work.available"]);
    expect(webhookView(w.ctx, account.id)).toMatchObject({ events: ["payout.invoice_requested", "work.available"], eventsPicked: true });
    setWebhook(w.ctx, account.id, "https://b.example.com/hook");
    expect(webhookView(w.ctx, account.id)).toMatchObject({ url: "https://b.example.com/hook", events: ["payout.invoice_requested", "work.available"] });
    setWebhook(w.ctx, account.id, "https://b.example.com/hook", null);
    expect(webhookView(w.ctx, account.id)?.eventsPicked).toBe(false);
    expect(one(w.ctx.db, "SELECT events FROM webhooks WHERE account_id = ?", account.id)).toEqual({ events: null });
  });
});
