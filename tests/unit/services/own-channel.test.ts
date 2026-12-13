import { describe, expect, it } from "vitest";
import { all, one } from "~/server/db/db";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { watchChannels } from "~/server/engine/jobs";
import { createAccount, registerNode } from "~/server/services/accounts";
import { MAX_OWN_CHANNELS, MIN_OWN_SHARE_CKB, requestChannel, requestGrant, setupView } from "~/server/services/nodes";
import { createProject } from "~/server/services/projects";
import { pairwiseItems, world, type TestWorld } from "./helpers";

/**
 * A channel the visitor asks for from the node panel ("Open channel"), paid with the node's own on-chain CKB: no grant,
 * the share the visitor chose. The platform still opens it (it never auto-accepts channels from strangers), and the
 * node accepts with that share.
 */

async function browserNode(w: TestWorld, name: string, args: string) {
  const { account } = createAccount(w.ctx, name);
  const nodeId = "03" + args.replace(/^0x/, "").padStart(64, "0");
  await registerNode(w.ctx, account.id, { nodeId, kind: "browser", fundingLock: { codeHash: "0x" + "1".repeat(64), hashType: "type", args } });
  w.payments.connected.add(nodeId);
  return { account, nodeId, address: `ckt-fake-${args.replace(/^0x/, "")}` };
}

describe("a channel from the node's own CKB", () => {
  it("opens with the share the visitor chose, without a grant", async () => {
    const w = world(30);
    const { account, address } = await browserNode(w, "Own", "0x0a0b");
    const ref = "own:k3j4h5g6";

    let view = await setupView(w.ctx, account.id, "requester", ref);
    expect(view.grantNeeded).toBe(false);
    expect(view.grant).toBeNull();
    expect(view.channel.status).toBe("none");
    await expect(requestGrant(w.ctx, account.id, "requester", ref)).rejects.toThrow(/needs no grant/);

    // The node must hold its share plus the change cell and fee (62 CKB) on chain.
    await expect(requestChannel(w.ctx, account.id, "requester", ref, { shareCkb: 300 })).rejects.toThrow(/362 CKB on chain.*has 0 CKB/);
    w.chain.balances.set(address, 400n * CKB);
    const { temporaryChannelId, peerShare } = await requestChannel(w.ctx, account.id, "requester", ref, { shareCkb: 300 });
    expect(peerShare).toBe(300n * CKB);
    const row = one<{ platform_amount: string; peer_amount: string }>(w.ctx.db, "SELECT platform_amount, peer_amount FROM channel_opens WHERE ref = ?", ref)!;
    expect(row).toEqual({ platform_amount: String(150n * CKB), peer_amount: String(300n * CKB) });
    // Asked again while the node accepts: the same channel and share, even if another amount is sent.
    expect(await requestChannel(w.ctx, account.id, "requester", ref, { shareCkb: 500 })).toEqual({ temporaryChannelId, peerShare: 300n * CKB, currency: "CKB", autoAccept: false });

    w.payments.readyChannel(temporaryChannelId, 200n * CKB);
    await watchChannels(w.ctx);
    view = await setupView(w.ctx, account.id, "requester", ref);
    expect(view.channel.status).toBe("ready");
    expect(view.channel.nodeCanSend).toBe(200n * CKB);
  });

  it("lets a project be funded over it with no grant and no new channel", async () => {
    const w = world(31);
    const { account, address } = await browserNode(w, "Lab", "0x0c0d");
    w.chain.balances.set(address, 400n * CKB);
    const own = await requestChannel(w.ctx, account.id, "requester", "own:a1b2c3d4", { shareCkb: 300 });
    w.payments.readyChannel(own.temporaryChannelId, 200n * CKB);
    await watchChannels(w.ctx);

    // A budget of about 35 CKB (20 items × 1.4 × 1 CKB, plus gold overhead and fee) fits in the 200 CKB the node can send.
    const project = createProject(w.ctx, account.id, { title: "Rate", taskType: "pairwise", instructions: "Pick.", price: CKB, items: pairwiseItems(12, 20) });
    const view = await setupView(w.ctx, account.id, "requester", project.id);
    expect(view.channel.status).toBe("ready");
  });

  it("refuses a share below the minimum, a share that is not whole CKB, and a ref that is not its own kind", async () => {
    const w = world(32);
    const { account, address } = await browserNode(w, "Low", "0x0e0f");
    w.chain.balances.set(address, 10_000n * CKB);
    await expect(requestChannel(w.ctx, account.id, "requester", "own:aaaa1111", { shareCkb: MIN_OWN_SHARE_CKB - 1 })).rejects.toThrow(
      new RegExp(`at least ${MIN_OWN_SHARE_CKB} CKB`),
    );
    await expect(requestChannel(w.ctx, account.id, "requester", "own:aaaa1111", { shareCkb: 200.5 })).rejects.toThrow(/whole CKB/);
    await expect(requestChannel(w.ctx, account.id, "requester", "own:aaaa1111")).rejects.toThrow(/how much/);
    await expect(requestChannel(w.ctx, account.id, "requester", "own:../x", { shareCkb: 300 })).rejects.toThrow(/not found/i);
  });

  it(`keeps the limit of ${MAX_OWN_CHANNELS} when many requests arrive at once`, async () => {
    // Found by the independent review (2026-12-07): the count ran before four awaits and the insert after them, so 20
    // requests sent together each counted none and the platform opened 20 channels.
    const w = world(35);
    const { account, address } = await browserNode(w, "Burst", "0x2a2b");
    w.chain.balances.set(address, 100_000n * CKB);
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) => requestChannel(w.ctx, account.id, "requester", `own:burst00${i}`, { shareCkb: 200 })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(MAX_OWN_CHANNELS);
    expect((await w.payments.channels()).length).toBe(MAX_OWN_CHANNELS);
  });

  it("links each request to its own channel, not to another request's", async () => {
    // Found by the independent review: a request whose channel was never accepted (the page reloaded) took the next
    // request's ready channel, and that request was then marked aborted and asked for yet another channel.
    const w = world(36);
    const { account, address } = await browserNode(w, "Reload", "0x3a3b");
    w.chain.balances.set(address, 10_000n * CKB);
    await requestChannel(w.ctx, account.id, "requester", "own:first0001", { shareCkb: 200 });
    const second = await requestChannel(w.ctx, account.id, "requester", "own:second001", { shareCkb: 200 });
    w.payments.readyChannel(second.temporaryChannelId, 100n * CKB);
    w.advance(61_000);
    await watchChannels(w.ctx);
    const rows = Object.fromEntries(
      all<{ ref: string; status: string; channel_id: string | null }>(w.ctx.db, "SELECT ref, status, channel_id FROM channel_opens").map((r) => [r.ref, r]),
    );
    expect(rows["own:second001"]).toMatchObject({ status: "ready", channel_id: second.temporaryChannelId });
    expect(rows["own:first0001"]).toMatchObject({ status: "requested", channel_id: null });
    expect((await setupView(w.ctx, account.id, "requester", "own:second001")).channel.status).toBe("ready");
  });

  it(`allows a node at most ${MAX_OWN_CHANNELS} such channels at a time`, async () => {
    const w = world(33);
    const { account, address } = await browserNode(w, "Many", "0x1a1b");
    w.chain.balances.set(address, 10_000n * CKB);
    for (let i = 0; i < MAX_OWN_CHANNELS; i++) {
      const ch = await requestChannel(w.ctx, account.id, "requester", `own:chan000${i}`, { shareCkb: 200 });
      w.payments.readyChannel(ch.temporaryChannelId, 100n * CKB);
      await watchChannels(w.ctx);
    }
    await expect(requestChannel(w.ctx, account.id, "requester", "own:chan0009", { shareCkb: 200 })).rejects.toThrow(
      new RegExp(`at most ${MAX_OWN_CHANNELS}`),
    );
    // Requests still waiting for their accept count too.
    const w2 = world(34);
    const n2 = await browserNode(w2, "Waiting", "0x1c1d");
    w2.chain.balances.set(n2.address, 10_000n * CKB);
    for (let i = 0; i < MAX_OWN_CHANNELS; i++) await requestChannel(w2.ctx, n2.account.id, "requester", `own:wait000${i}`, { shareCkb: 200 });
    await expect(requestChannel(w2.ctx, n2.account.id, "requester", "own:wait0009", { shareCkb: 200 })).rejects.toThrow(new RegExp(`at most ${MAX_OWN_CHANNELS}`));

    // Once one of them is closed (a cash-out), another may be opened.
    const first = one<{ channel_id: string }>(w.ctx.db, "SELECT channel_id FROM channel_opens WHERE ref = 'own:chan0000'")!;
    await w.payments.abandonChannel(first.channel_id);
    await expect(requestChannel(w.ctx, account.id, "requester", "own:chan0009", { shareCkb: 200 })).resolves.toMatchObject({ peerShare: 200n * CKB });
  });
});
