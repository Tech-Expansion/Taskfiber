import type { AppContext } from "../context";
import { all, one, run } from "../db/db";
import { formatCkb, SHANNONS_PER_CKB } from "../domain/money";
import { CHANGE_AND_FEE_CKB, MAX_OWN_CHANNELS, MIN_OWN_SHARE_CKB, shareProblem } from "../domain/own-channel";
import type { PlatformChannel } from "../payments/port";
import { AppError, conflict, forbidden, logEvent, newId } from "../util";
import { nodeOf, type NodeRecord } from "./accounts";
import { budgetEstimate, requireOwner } from "./projects";

/**
 * Payout and funding setup of an account's Fiber node (docs/ARCHITECTURE.md, "Node setup"):
 * 1. a grant of testnet CKB to the node's own address, so it can put its share into a channel (spike S1: the share plus a
 *    change cell of at least 61 CKB);
 * 2. a private channel the platform opens to the node (open_channel), which the node accepts with its share
 *    (accept_channel, CKBolt hub-accept.ts on the browser side).
 * Workers get theirs after passing a qualification test; requesters per project, sized to the budget.
 *
 * A visitor may also ask for a channel paid with the node's own CKB (the node panel's "Open channel", ref "own:<id>"):
 * no grant, the share the visitor chose. The platform still opens it: its node never auto-accepts channels from
 * strangers (deploy/compose.yaml).
 *
 * Grants are for the browser nodes people start on the site, as onboarding on the testnet. An fnn node the account runs
 * (kind "external", e.g. an AI agent's wallet) funds its own share: grants handed out to scripted accounts would drain the
 * grant wallet (decided 2026-12-12). Registered with its funding lock (node_info
 * default_funding_lock_script), its share is checked on chain before the platform opens the channel; it accepts the
 * channel with accept_channel. Idle worker channels are closed by the engine (server/engine/idle-channels.ts).
 */

export type Purpose = "worker" | "requester";

/** A funding transaction's change cell needs at least 61 CKB (spike S1), plus a margin for the fee. */
export const CHANGE_CELL_AND_FEE = BigInt(CHANGE_AND_FEE_CKB) * SHANNONS_PER_CKB;
/** A requester's share: the budget plus the channel reserve (about 100 CKB, never spendable) plus 5 CKB of margin. */
export const REQUESTER_SHARE_EXTRA = 105n * SHANNONS_PER_CKB;

const ckb = (n: number): bigint => BigInt(Math.round(n)) * SHANNONS_PER_CKB;

/** Prefix of a channel paid with the node's own CKB: "own:<id>", the id made by the browser for each request. */
export const OWN_REF = "own:";
const OWN_REF_PATTERN = /^own:[a-z0-9]{6,32}$/;
export const isOwnRef = (ref: string): boolean => OWN_REF_PATTERN.test(ref);
export { MAX_OWN_CHANNELS, MIN_OWN_SHARE_CKB };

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
  /** False for a channel paid with the node's own CKB: the node opens it without a grant. */
  grantNeeded: boolean;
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
  const own = purpose === "requester" && isOwnRef(ref);
  if (!node) return { node, connected: false, grantNeeded: !own, grant: null, channel: none, platform };
  // Only a browser node gets a grant; an fnn node pays its share itself.
  const grantNeeded = !own && node.kind === "browser";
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
  // after the first funding its channel holds little more than its reserve, so a top-up needs a new channel. An own
  // channel is ready when the very channel opened for its ref is.
  const ownReady = own
    ? one<{ channel_id: string }>(ctx.db, "SELECT channel_id FROM channel_opens WHERE node_id = ? AND ref = ? AND status = 'ready'", node.nodeId, ref)
    : null;
  const enough = own
    ? !!ownReady && ready.some((c) => c.channelId === ownReady.channel_id)
    : purpose === "worker"
      ? ready.length > 0
      : ready.length > 0 && nodeCanSend >= sharesFor(ctx, accountId, purpose, ref).peerShare - REQUESTER_SHARE_EXTRA;
  const channel: ChannelView = enough
    ? { status: "ready", channelId: ownReady?.channel_id ?? ready[0]!.channelId, platformCanSend, nodeCanSend, temporaryChannelId: null }
    : pending
      ? { status: opening ? "opening" : "requested", channelId: null, platformCanSend, nodeCanSend, temporaryChannelId: pending.temporary_channel_id }
      : opening && !own
        ? { ...none, status: "opening" }
        : { ...none, platformCanSend, nodeCanSend };
  return { node, connected, grantNeeded, grant: grantNeeded ? grantRow(ctx, node.nodeId, purpose, ref) : null, channel, platform };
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
  // Any account with a node may open a channel from its own CKB; the per-node limit is in requestChannel.
  if (purpose === "requester" && isOwnRef(ref)) return;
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
export async function requestGrant(ctx: AppContext, accountId: string, purpose: Purpose, ref: string, opts: { viaApiKey?: boolean } = {}): Promise<GrantView> {
  if (isOwnRef(ref)) throw conflict("no_grant", "A channel paid with your node's own CKB needs no grant.");
  if (opts.viaApiKey) throw forbidden("Grants are for the browser nodes people start on the site, not for API keys. Fund your node's share yourself (testnet faucet).");
  assertEligible(ctx, accountId, purpose, ref);
  const node = nodeOf(ctx, accountId);
  if (!node) throw new AppError(409, "no_node", "Start your Fiber node in this browser first.");
  if (node.kind !== "browser" || !node.address) {
    const { peerShare } = sharesFor(ctx, accountId, purpose, ref);
    throw conflict(
      "no_grant",
      `TaskFiber grants CKB only to browser nodes started on the site. Your fnn node pays its own share: ${formatCkb(peerShare + CHANGE_CELL_AND_FEE)} CKB on chain (testnet faucet).`,
    );
  }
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

/** The shares of a channel from the node's own CKB: the visitor's chosen share, and the platform's usual requester share. */
function ownShares(ctx: AppContext, shareCkb: number | undefined): { peerShare: bigint; platformShare: bigint } {
  if (shareCkb === undefined) throw new AppError(400, "bad_request", "Say how much CKB your node puts into the channel (shareCkb).");
  if (!Number.isInteger(shareCkb)) throw new AppError(400, "bad_request", "The share is a whole CKB amount.");
  const problem = shareProblem(shareCkb, null);
  if (problem) throw new AppError(400, "bad_request", problem);
  return { peerShare: BigInt(shareCkb) * SHANNONS_PER_CKB, platformShare: ckb(ctx.env.requesterChannelCkb) };
}

/**
 * Opens the platform's channel to the node: the node must be connected and, for a browser node, hold its share plus a
 * change cell on chain. Answers the temporary channel id the node then accepts with `peerShare`. A request still waiting
 * for its accept is answered again, with the share it was made with, instead of opening a second channel. A channel from
 * the node's own CKB (ref "own:<id>") takes the share the visitor chose (`shareCkb`).
 */
export async function requestChannel(
  ctx: AppContext,
  accountId: string,
  purpose: Purpose,
  ref: string,
  opts: { shareCkb?: number } = {},
): Promise<{ temporaryChannelId: string; peerShare: bigint }> {
  assertEligible(ctx, accountId, purpose, ref);
  const own = purpose === "requester" && isOwnRef(ref);
  const node = nodeOf(ctx, accountId);
  if (!node) throw new AppError(409, "no_node", "Start your Fiber node first.");
  return oneAtATime(node.nodeId, () => openFor(ctx, accountId, node, purpose, ref, own, opts));
}

/**
 * Channel requests for one node run one at a time: the checks (the limit, a channel already there) read the database
 * and the node, and the row is written only after the platform's open_channel, so a burst of requests would otherwise
 * all pass the checks. Found by the independent review (2026-12-07). In-process, as the app runs as one process; on
 * globalThis, because Next.js may load this module more than once.
 */
function oneAtATime<T>(nodeId: string, fn: () => Promise<T>): Promise<T> {
  const locks = ((globalThis as { [CHANNEL_LOCKS]?: Map<string, Promise<unknown>> })[CHANNEL_LOCKS] ??= new Map());
  const run = (locks.get(nodeId) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => undefined);
  locks.set(nodeId, tail);
  void tail.then(() => {
    if (locks.get(nodeId) === tail) locks.delete(nodeId);
  });
  return run;
}
const CHANNEL_LOCKS = Symbol.for("taskfiber.channelRequests");

async function openFor(
  ctx: AppContext,
  accountId: string,
  node: NodeRecord,
  purpose: Purpose,
  ref: string,
  own: boolean,
  opts: { shareCkb?: number },
): Promise<{ temporaryChannelId: string; peerShare: bigint }> {
  const waiting = one<{ temporary_channel_id: string; peer_amount: string }>(
    ctx.db,
    "SELECT temporary_channel_id, peer_amount FROM channel_opens WHERE node_id = ? AND purpose = ? AND ref = ? AND status = 'requested' AND created_at > ?",
    node.nodeId,
    purpose,
    ref,
    ctx.now() - ACCEPT_TIMEOUT_MS,
  );
  if (waiting) return { temporaryChannelId: waiting.temporary_channel_id, peerShare: BigInt(waiting.peer_amount) };
  const { peerShare, platformShare } = own ? ownShares(ctx, opts.shareCkb) : sharesFor(ctx, accountId, purpose, ref);

  const channels = await ctx.payments.channels(node.nodeId);
  const { platformCanSend, nodeCanSend } = liquidity(channels);
  if (own) {
    // Open or opening own channels of this node: requested ones, and ready ones whose channel is still listed.
    const live = all<{ status: string; channel_id: string | null }>(
      ctx.db,
      "SELECT status, channel_id FROM channel_opens WHERE node_id = ? AND ref LIKE 'own:%' AND status IN ('requested', 'ready')",
      node.nodeId,
    ).filter((r) => r.status === "requested" || channels.some((c) => c.channelId === r.channel_id));
    if (live.length >= MAX_OWN_CHANNELS) {
      throw conflict("own_channel_limit", `A node may have at most ${MAX_OWN_CHANNELS} channels from its own CKB with TaskFiber at a time. Close one first (Cash out).`);
    }
  } else {
    // The node's share less its reserve is what it can pay: enough to fund the budget means the channel is there already.
    const enough = purpose === "worker" ? platformCanSend > 0n : nodeCanSend > 0n && nodeCanSend >= peerShare - REQUESTER_SHARE_EXTRA;
    if (enough) throw conflict("channel_exists", "Your node already has a ready channel with TaskFiber.");
  }
  if (channels.some((c) => c.status === "opening" && !c.awaitingAccept)) throw conflict("channel_opening", "A channel with TaskFiber is already being opened.");
  if (!(await ctx.payments.isConnected(node.nodeId))) throw new AppError(409, "not_connected", "Your node is not connected to TaskFiber's node yet.");
  // A node with a known address (a browser node, or an fnn node registered with its funding lock) must hold its share
  // first, or its accept would fail (spike S1). Without an address there is nothing to check: fnn says so when it accepts.
  if (node.address) {
    const balance = await ctx.chain.balanceOf(node.address);
    if (balance < peerShare + CHANGE_CELL_AND_FEE) {
      throw new AppError(
        409,
        "fund_first",
        `Your node needs ${formatCkb(peerShare + CHANGE_CELL_AND_FEE)} CKB on chain first: its share plus ${CHANGE_AND_FEE_CKB} CKB for the change and the fee (it has ${formatCkb(balance)} CKB).`,
      );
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
