import { describe, expect, it } from "vitest";
import { all, one } from "~/server/db/db";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { watchChannels } from "~/server/engine/jobs";
import { closeIdleWorkerChannels, DAY_MS, IDLE_CLOSES_PER_PASS } from "~/server/engine/idle-channels";
import { createAccount, registerNode } from "~/server/services/accounts";
import { requestChannel, setupView } from "~/server/services/nodes";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { goldOf, requesterWithProject, world, type TestWorld } from "./helpers";

/**
 * Idle worker channels (server/engine/idle-channels.ts): TaskFiber closes a worker's channel after
 * WORKER_CHANNEL_IDLE_DAYS (3) with no payout and no batch, so its 500 CKB come back. Cooperatively while the node is
 * online, by force when it is not; never while a batch is open or a payout is on its way.
 */

function activeProject(w: TestWorld) {
  const made = requesterWithProject(w);
  w.ctx.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(made.project.id);
  w.ctx.db.prepare("INSERT INTO ledger (project_id, kind, amount, ref, created_at) VALUES (?, 'funding', ?, ?, 0)").run(made.project.id, (1000n * CKB).toString(), `f-${made.project.id}`);
  return made.project;
}

let n = 0;

/** A qualified worker whose fnn node has a ready payout channel with TaskFiber, opened through the API. */
async function workerWithChannel(w: TestWorld, projectId: string, name: string) {
  const { account } = createAccount(w.ctx, name);
  const args = "0x" + (++n).toString(16).padStart(4, "0");
  const nodeId = "03" + args.slice(2).padStart(64, "0");
  await registerNode(w.ctx, account.id, { nodeId, kind: "external", fundingLock: { codeHash: "0x" + "1".repeat(64), hashType: "type", args } });
  w.payments.connected.add(nodeId);
  const q = startQualification(w.ctx, account.id, projectId);
  submitQualification(w.ctx, account.id, projectId, Object.fromEntries(q.items.map((i) => [i.id, goldOf(w, i.id)!])));
  w.chain.balances.set(`ckt-fake-${args.slice(2)}`, 200n * CKB);
  const { temporaryChannelId } = await requestChannel(w.ctx, account.id, "worker", "worker");
  w.payments.readyChannel(temporaryChannelId, 100n * CKB);
  await watchChannels(w.ctx);
  return { account, nodeId, channelId: temporaryChannelId };
}

const statusOf = (w: TestWorld, channelId: string) => w.payments.channelList.find((c) => c.channelId === channelId)!.status;
const closes = (w: TestWorld) =>
  all<{ ref: string; data: string }>(w.ctx.db, "SELECT ref, data FROM events WHERE kind = 'channel.idle_closed' ORDER BY id").map((e) => ({ ref: e.ref, ...JSON.parse(e.data) }));

describe("idle worker channels", () => {
  it("closes one idle for 3 days: cooperatively while the node is online, by force when it is not", async () => {
    const w = world(61);
    const project = activeProject(w);
    const online = await workerWithChannel(w, project.id, "Online");
    const offline = await workerWithChannel(w, project.id, "Offline");
    w.payments.connected.delete(offline.nodeId);

    w.advance(3 * DAY_MS - 60_000);
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);
    w.advance(2 * 60_000);
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(2);
    expect(statusOf(w, online.channelId)).toBe("closing");
    expect(statusOf(w, offline.channelId)).toBe("closing");
    expect(closes(w).map((c) => [c.channelId, c.force, c.idleDays, c.platformBalance])).toEqual([
      [online.channelId, false, 3, String(500n * CKB)],
      [offline.channelId, true, 3, String(500n * CKB)],
    ]);
    expect(all(w.ctx.db, "SELECT close_reason FROM channel_opens ORDER BY created_at")).toEqual([
      { close_reason: "idle, closed cooperatively" },
      { close_reason: "idle, force-closed (node offline)" },
    ]);
    // Done once; the worker who comes back asks for a new channel.
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);
    expect((await setupView(w.ctx, online.account.id, "worker", "worker")).channel.status).toBe("none");
  });

  it("counts batches and payouts as use, and never closes while a batch is open or a payout is on its way", async () => {
    const w = world(62);
    const project = activeProject(w);
    const { account, channelId } = await workerWithChannel(w, project.id, "Busy");

    w.advance(2 * DAY_MS);
    const batch = requestBatch(w.ctx, account.id, project.id);
    // An open batch: busy, even when everything else looks old.
    w.ctx.db.prepare("UPDATE batches SET issued_at = issued_at - ? WHERE id = ?").run(5 * DAY_MS, batch.id);
    w.ctx.db.prepare("UPDATE channel_opens SET updated_at = updated_at - ?").run(5 * DAY_MS);
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);

    const result = submitBatch(w.ctx, account.id, batch.id, batch.items.map((i) => ({ itemId: i.id, value: goldOf(w, i.id) ?? "A", ms: 4_000 })));
    expect(result.status).toBe("passed");
    w.advance(4 * DAY_MS);
    // The payout waits for the worker's invoice: still busy.
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);
    w.ctx.db.prepare("UPDATE transfers SET status = 'paid', paid_at = ? WHERE id = ?").run(w.ctx.now(), result.payout!.id);
    // Paid just now: in use.
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);
    w.advance(3 * DAY_MS);
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(1);
    expect(statusOf(w, channelId)).toBe("closing");
  });

  it("leaves a channel the worker closed already, and requester channels", async () => {
    const w = world(63);
    const project = activeProject(w);
    const { channelId } = await workerWithChannel(w, project.id, "Gone");
    w.payments.channelList.find((c) => c.channelId === channelId)!.status = "closing"; // Cash out
    const { channelId: requesterChannel } = await workerWithChannel(w, project.id, "Lab");
    w.ctx.db.prepare("UPDATE channel_opens SET purpose = 'requester', ref = 'own:abcdef12' WHERE channel_id = ?").run(requesterChannel);

    w.advance(10 * DAY_MS);
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);
    expect(one(w.ctx.db, "SELECT close_reason FROM channel_opens WHERE channel_id = ?", channelId)).toEqual({ close_reason: "found closing" });
    expect(statusOf(w, requesterChannel)).toBe("ready");
  });

  it(`closes at most ${IDLE_CLOSES_PER_PASS} a pass, the longest idle first, and tries a refused close again`, async () => {
    const w = world(64);
    const project = activeProject(w);
    const made = [];
    for (const name of ["A", "B", "C", "D"]) {
      made.push(await workerWithChannel(w, project.id, name));
      w.advance(60_000);
    }
    w.advance(3 * DAY_MS);
    const real = w.payments.closeChannel.bind(w.payments);
    w.payments.closeChannel = async () => {
      throw new Error("a TLC is pending");
    };
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);
    expect(one(w.ctx.db, "SELECT COUNT(*) n FROM events WHERE kind = 'channel.idle_close_failed'")).toEqual({ n: 4 });
    w.payments.closeChannel = real;
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(IDLE_CLOSES_PER_PASS);
    expect(closes(w).map((c) => c.channelId)).toEqual(made.slice(0, 3).map((m) => m.channelId));
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(1);
    expect(statusOf(w, made[3]!.channelId)).toBe("closing");
  });

  it("does nothing when WORKER_CHANNEL_IDLE_DAYS is 0", async () => {
    const w = world(65);
    const project = activeProject(w);
    const { channelId } = await workerWithChannel(w, project.id, "Kept");
    w.ctx.env = { ...w.ctx.env, workerChannelIdleDays: 0 };
    w.advance(30 * DAY_MS);
    expect(await closeIdleWorkerChannels(w.ctx)).toBe(0);
    expect(statusOf(w, channelId)).toBe("ready");
  });
});
