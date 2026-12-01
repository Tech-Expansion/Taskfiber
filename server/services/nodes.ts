import type { AppContext } from "../context";
import { all, one, run } from "../db/db";
import { SHANNONS_PER_CKB } from "../domain/money";
import type { PlatformChannel } from "../payments/port";
import { AppError, conflict, logEvent, newId } from "../util";
import { nodeOf, type NodeRecord } from "./accounts";
import { budgetEstimate, requireOwner } from "./projects";

/**
 * Payout and funding setup of an account's Fiber node (docs/ARCHITECTURE.md, "Node setup"):
 * 1. a grant of testnet CKB to the node's own address, so it can put its share into a channel (spike S1: the share plus a
 *    change cell of at least 61 CKB);
 * 2. a private channel the platform opens to the node (open_channel), which the node accepts with its share
 *    (accept_channel, CKBolt hub-accept.ts on the browser side).
 * Workers get theirs after passing a qualification test; requesters per project, sized to the budget.
 */

export type Purpose = "worker" | "requester";

/** A funding transaction's change cell needs at least 61 CKB (spike S1), plus a margin for the fee. */
export const CHANGE_CELL_AND_FEE = 62n * SHANNONS_PER_CKB;
/** A requester's share: the budget plus the channel reserve (about 100 CKB, never spendable) plus 5 CKB of margin. */
export const REQUESTER_SHARE_EXTRA = 105n * SHANNONS_PER_CKB;

const ckb = (n: number): bigint => BigInt(Math.round(n)) * SHANNONS_PER_CKB;

export interface GrantView {
  id: string;
  status: "queued" | "sent" | "confirmed" | "failed";
  amount: bigint;
  txHash: string | null;
  error: string | null;
}

export interface ChannelView {
  status: "none" | "requested" | "opening" | "ready";
  channelId: string | null;
  /** What the platform can still pay into this node over ready channels (its side less the reserve). */
  platformCanSend: bigint;
  /** What the node can still pay the platform over ready channels (its side less the reserve). */
  nodeCanSend: bigint;
  temporaryChannelId: string | null;
}

export interface SetupView {
  node: NodeRecord | null;
  connected: boolean;
  grant: GrantView | null;
  channel: ChannelView;
  platform: { nodeId: string; dialAddrs: string[] };
}

/** The latest grant for a node, purpose and ref (a refill is stored as "<ref>~2", "<ref>~3"). */
function grantRow(ctx: AppContext, nodeId: string, purpose: Purpose, ref: string): GrantView | null {
  const r = one<{ id: string; status: GrantView["status"]; amount: string; tx_hash: string | null; error: string | null }>(
    ctx.db,
    "SELECT * FROM grants WHERE node_id = ? AND purpose = ? AND (ref = ? OR ref LIKE ?) ORDER BY created_at DESC, rowid DESC LIMIT 1",
    nodeId,
    purpose,
    ref,
    `${ref}~%`,
  );
  return r ? { id: r.id, status: r.status, amount: BigInt(r.amount), txHash: r.tx_hash, error: r.error } : null;
}

const grantCount = (ctx: AppContext, nodeId: string, purpose: Purpose, ref: string): number =>
  one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM grants WHERE node_id = ? AND purpose = ? AND (ref = ? OR ref LIKE ?)", nodeId, purpose, ref, `${ref}~%`)!.n;

/** Grants a node may get for one purpose and ref: the first, plus refills after its channel was closed (cash-out). */
export const MAX_GRANTS_PER_REF = 3;

/**
 * Spendable amounts over ready CKB channels with `peer`. fnn's list_channels balances already leave out each side's
 * reserve (measured on testnet 2026-11-30: a 1,000 + 100 CKB channel lists 900 in all), so they are used as they are.
 */
export function liquidity(channels: readonly PlatformChannel[]): { platformCanSend: bigint; nodeCanSend: bigint; ready: PlatformChannel[] } {
  const ready = channels.filter((c) => c.status === "ready" && c.isCkb);
  return {
    ready,
    platformCanSend: ready.reduce((t, c) => t + c.localBalance, 0n),
    nodeCanSend: ready.reduce((t, c) => t + c.remoteBalance, 0n),
  };
}

export async function setupView(ctx: AppContext, accountId: string, purpose: Purpose, ref: string): Promise<SetupView> {
  const info = await ctx.payments.info();
  const platform = { nodeId: info.nodeId, dialAddrs: ctx.env.platformDialAddrs };
  const node = nodeOf(ctx, accountId);
  const none: ChannelView = { status: "none", channelId: null, platformCanSend: 0n, nodeCanSend: 0n, temporaryChannelId: null };
  if (!node) return { node, connected: false, grant: null, channel: none, platform };
  const [connected, channels] = await Promise.all([ctx.payments.isConnected(node.nodeId), ctx.payments.channels(node.nodeId)]);
  const { platformCanSend, nodeCanSend, ready } = liquidity(channels);
  const pending = one<{ temporary_channel_id: string; created_at: number }>(
    ctx.db,
    "SELECT temporary_channel_id, created_at FROM channel_opens WHERE node_id = ? AND purpose = ? AND ref = ? AND status = 'requested' ORDER BY created_at DESC LIMIT 1",
    node.nodeId,
    purpose,
    ref,
  );
  const opening = channels.some((c) => c.status === "opening");
  // A worker needs any ready channel (the platform pays into it). A requester needs one that can pay this ref's amount:
  // after the first funding its channel holds little more than its reserve, so a top-up needs a new channel.
  const enough = purpose === "worker" ? ready.length > 0 : ready.length > 0 && nodeCanSend >= sharesFor(ctx, accountId, purpose, ref).peerShare - REQUESTER_SHARE_EXTRA;
  const channel: ChannelView = enough
    ? { status: "ready", channelId: ready[0]!.channelId, platformCanSend, nodeCanSend, temporaryChannelId: null }
    : pending
      ? { status: opening ? "opening" : "requested", channelId: null, platformCanSend, nodeCanSend, temporaryChannelId: pending.temporary_channel_id }
      : opening
        ? { ...none, status: "opening" }
        : none;
  return { node, connected, grant: grantRow(ctx, node.nodeId, purpose, ref), channel, platform };
}

/** Prefix of a requester ref for a top-up: "topup:<fundingId>". The first funding's ref is the project id. */
export const TOPUP_REF = "topup:";

/** What a requester's channel must be able to pay: the budget estimate (first funding) or the top-up's amount. */
function requesterNeed(ctx: AppContext, accountId: string, ref: string): bigint {
  if (ref.startsWith(TOPUP_REF)) {
    const f = one<{ project_id: string; amount: string; status: string }>(ctx.db, "SELECT project_id, amount, status FROM fundings WHERE id = ?", ref.slice(TOPUP_REF.length));
    if (!f) throw new AppError(404, "not_found", "Top-up not found.");
    requireOwner(ctx, f.project_id, accountId);
    return BigInt(f.amount);
  }
  return budgetEstimate(ctx, requireOwner(ctx, ref, accountId)).total;
}

/** The share the node puts into the platform's channel, and the grant that lets it. */
export function sharesFor(ctx: AppContext, accountId: string, purpose: Purpose, ref: string): { peerShare: bigint; platformShare: bigint; grant: bigint } {
  if (purpose === "worker") {
    return { peerShare: ckb(ctx.env.workerContributionCkb), platformShare: ckb(ctx.env.workerChannelCkb), grant: ckb(ctx.env.workerGrantCkb) };
  }
  // The requester's share pays the budget (or the top-up) and keeps the reserve; the grant adds the change cell and fees.
  const budget = requesterNeed(ctx, accountId, ref);
  let peerShare = budget + REQUESTER_SHARE_EXTRA;
  let grant = budget + ckb(ctx.env.requesterGrantExtraCkb);
  const max = ckb(ctx.env.requesterGrantMaxCkb);
  if (grant > max) {
    peerShare -= grant - max;
    grant = max;
  }
  return { peerShare, platformShare: ckb(ctx.env.requesterChannelCkb), grant };
}

function assertEligible(ctx: AppContext, accountId: string, purpose: Purpose, ref: string): void {
  if (purpose === "worker") {
    const passed = one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM worker_projects WHERE account_id = ? AND status IN ('active', 'blocked')", accountId)!.n;
    if (passed === 0) throw new AppError(409, "not_qualified", "Pass a qualification test first: the payout channel is set up for qualified workers.");
  } else {
    // Throws unless the account owns the project (or the top-up's project).
    requesterNeed(ctx, accountId, ref);
  }
}

/**
 * Queues the grant; the engine sends it (jobs.ts, sendGrants). One grant per node, purpose and ref, except a refill:
 * once the first grant is spent on a channel that is now closed (the worker cashed out), and the node can no longer
 * fund a new share, it may get another, up to MAX_GRANTS_PER_REF in all.
 */
export async function requestGrant(ctx: AppContext, accountId: string, purpose: Purpose, ref: string): Promise<GrantView> {
  assertEligible(ctx, accountId, purpose, ref);
  const node = nodeOf(ctx, accountId);
  if (!node?.address) throw new AppError(409, "no_node", "Start your Fiber node in this browser first.");
  const existing = grantRow(ctx, node.nodeId, purpose, ref);
  const { grant, peerShare } = sharesFor(ctx, accountId, purpose, ref);
  let refill = false;
  if (existing?.status === "confirmed") {
    const channels = await ctx.payments.channels(node.nodeId);
    const usable = channels.some((c) => c.isCkb && (c.status === "opening" || (c.status === "ready" && (purpose === "worker" ? c.localBalance > 0n : c.remoteBalance > 0n))));
    const balance = await ctx.chain.balanceOf(node.address);
    refill = !usable && balance < peerShare + CHANGE_CELL_AND_FEE;
    if (!refill) return existing;
    if (grantCount(ctx, node.nodeId, purpose, ref) >= MAX_GRANTS_PER_REF) {
      throw new AppError(409, "grant_limit", "This node already received its reserve grants. Fund it with testnet CKB from the faucet to open a new channel.");
    }
  } else if (existing && existing.status !== "failed") return existing;
  const now = ctx.now();
  if (refill) {
    ref = `${ref}~${grantCount(ctx, node.nodeId, purpose, ref) + 1}`;
  }
  if (existing && !refill) {
    run(ctx.db, "UPDATE grants SET status = 'queued', error = NULL, tx_hash = NULL, updated_at = ? WHERE id = ?", now, existing.id);
  } else {
    run(
      ctx.db,
      "INSERT INTO grants (id, account_id, node_id, purpose, ref, address, amount, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)",
      newId("grt"),
      accountId,
      node.nodeId,
      purpose,
      ref,
      node.address,
      grant.toString(),
      now,
      now,
    );
  }
  logEvent(ctx, "info", "grant.queued", { accountId, ref, data: { purpose, amount: grant, address: node.address, refill } });
  return grantRow(ctx, node.nodeId, purpose, ref.replace(/~\d+$/, ""))!;
}

/** How long the platform waits for a node to accept its channel before giving up on it (CKBolt uses 10 minutes). */
export const ACCEPT_TIMEOUT_MS = 10 * 60_000;

/**
 * Opens the platform's channel to the node: the node must be connected and, for a browser node, hold its share plus a
 * change cell on chain. Answers the temporary channel id the node then accepts with `peerShare`. A request still waiting
 * for its accept is answered again instead of opening a second channel.
 */
export async function requestChannel(
  ctx: AppContext,
  accountId: string,
  purpose: Purpose,
  ref: string,
): Promise<{ temporaryChannelId: string; peerShare: bigint }> {
  assertEligible(ctx, accountId, purpose, ref);
  const node = nodeOf(ctx, accountId);
  if (!node) throw new AppError(409, "no_node", "Start your Fiber node first.");
  const { peerShare, platformShare } = sharesFor(ctx, accountId, purpose, ref);
  const waiting = one<{ temporary_channel_id: string }>(
    ctx.db,
    "SELECT temporary_channel_id FROM channel_opens WHERE node_id = ? AND purpose = ? AND ref = ? AND status = 'requested' AND created_at > ?",
    node.nodeId,
    purpose,
    ref,
    ctx.now() - ACCEPT_TIMEOUT_MS,
  );
  if (waiting) return { temporaryChannelId: waiting.temporary_channel_id, peerShare };

  const channels = await ctx.payments.channels(node.nodeId);
  const { platformCanSend, nodeCanSend } = liquidity(channels);
  // The node's share less its reserve is what it can pay: enough to fund the budget means the channel is there already.
  const enough = purpose === "worker" ? platformCanSend > 0n : nodeCanSend > 0n && nodeCanSend >= peerShare - REQUESTER_SHARE_EXTRA;
  if (enough) throw conflict("channel_exists", "Your node already has a ready channel with TaskFiber.");
  if (channels.some((c) => c.status === "opening" && !c.awaitingAccept)) throw conflict("channel_opening", "A channel with TaskFiber is already being opened.");
  if (!(await ctx.payments.isConnected(node.nodeId))) throw new AppError(409, "not_connected", "Your node is not connected to TaskFiber's node yet.");
  if (node.kind === "browser" && node.address) {
    const balance = await ctx.chain.balanceOf(node.address);
    if (balance < peerShare + CHANGE_CELL_AND_FEE) {
      throw new AppError(409, "fund_first", `Your node needs ${peerShare + CHANGE_CELL_AND_FEE} shannons on chain first (it has ${balance}).`);
    }
  }
  const { temporaryChannelId } = await ctx.payments.openChannel({ peer: node.nodeId, amount: platformShare });
  const now = ctx.now();
  run(
    ctx.db,
    "INSERT INTO channel_opens (id, account_id, node_id, purpose, ref, platform_amount, peer_amount, temporary_channel_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)",
    newId("chn"),
    accountId,
    node.nodeId,
    purpose,
    ref,
    platformShare.toString(),
    peerShare.toString(),
    temporaryChannelId,
    now,
    now,
  );
  logEvent(ctx, "info", "channel.requested", { accountId, ref, data: { purpose, temporaryChannelId, platformShare, peerShare } });
  return { temporaryChannelId, peerShare };
}

export function openChannelRequests(ctx: AppContext): { id: string; nodeId: string; temporaryChannelId: string; createdAt: number; accountId: string }[] {
  return all<{ id: string; node_id: string; temporary_channel_id: string; created_at: number; account_id: string }>(
    ctx.db,
    "SELECT id, node_id, temporary_channel_id, created_at, account_id FROM channel_opens WHERE status = 'requested'",
  ).map((r) => ({ id: r.id, nodeId: r.node_id, temporaryChannelId: r.temporary_channel_id, createdAt: r.created_at, accountId: r.account_id }));
}
