import type { AppContext } from "../context";
import { all, one, run } from "../db/db";
import { aCurrency, RUSD_AUTO_ACCEPT, UDT_RESERVE_CKB, udtScriptOf, type Currency } from "../domain/assets";
import { formatCkb, SHANNONS_PER_CKB } from "../domain/money";
import { CHANGE_AND_FEE_CKB, MAX_OWN_CHANNELS, MIN_OWN_SHARE_CKB, shareProblem } from "../domain/own-channel";
import type { PlatformChannel } from "../payments/port";
import { AppError, conflict, forbidden, logEvent, newId } from "../util";
import { nodeOf, type NodeRecord } from "./accounts";
import { budgetEstimate, currencyOf, requireOwner } from "./projects";

/**
 * Payout and funding setup of an account's Fiber node (docs/ARCHITECTURE.md, "Node setup"):
 * 1. a grant of testnet CKB to the node's own address, so it can put its share into a channel (spike S1: the share plus a
 *    change cell of at least 61 CKB);
 * 2. a private channel the platform opens to the node (open_channel), which the node accepts with its share
 *    (accept_channel, CKBolt hub-accept.ts on the browser side).
 * Workers get theirs after passing a qualification test; requesters per project, sized to the budget.
 *
 * A visitor may also ask for a channel paid with the node's own CKB (the node panel's "Open channel", ref "own:<id>"):
 * no grant, the share the visitor chose. The platform still opens it: its node never auto-accepts CKB channels from
 * strangers (deploy/compose.yaml).
 *
 * Grants are for the browser nodes people start on the site, as onboarding on the testnet. An fnn node the account runs
 * (kind "external", e.g. an AI agent's wallet) funds its own share: grants handed out to scripted accounts would drain the
 * grant wallet (decided 2026-12-12). Registered with its funding lock (node_info
 * default_funding_lock_script), its share is checked on chain before the platform opens the channel; it accepts the
 * channel with accept_channel. Idle worker channels are closed by the engine (server/engine/idle-channels.ts).
 *
 * RUSD (server/domain/assets.ts) has channels of its own, set up per currency:
 * - a worker's: the platform opens it with WORKER_CHANNEL_RUSD, and the worker's node accepts it by itself (fnn's RUSD
 *   whitelist auto-accepts from 10 RUSD) putting no RUSD in, only its CKB reserve (about 180 CKB);
 * - a requester's: the requester's node opens it to the platform with its own RUSD (`selfOpen`), and the platform's node
 *   accepts it by itself. fnn v0.9.1 could not take tokens from the accepting side (CKBolt's research, "dual-funded UDT
 *   channels"), so the side that pays RUSD in is the side that opens.
 * The grant for an RUSD channel is CKB for that reserve (RUSD_RESERVE_GRANT_CKB); RUSD itself comes from Stable++'s
 * faucet or the requester's own wallet.
 */

export type Purpose = "worker" | "requester";

/** A funding transaction's change cell needs at least 61 CKB (spike S1), plus a margin for the fee. */
export const CHANGE_CELL_AND_FEE = BigInt(CHANGE_AND_FEE_CKB) * SHANNONS_PER_CKB;
/** A requester's share: the budget plus the channel reserve (about 100 CKB, never spendable) plus 5 CKB of margin. */
export const REQUESTER_SHARE_EXTRA = 105n * SHANNONS_PER_CKB;
/** CKB a node needs on chain to take part in an RUSD channel: its reserve, the change cell and the fee. */
export const RUSD_CHANNEL_CKB = BigInt(UDT_RESERVE_CKB) * SHANNONS_PER_CKB + CHANGE_CELL_AND_FEE;

const ckb = (n: number): bigint => BigInt(Math.round(n)) * SHANNONS_PER_CKB;
/** Whole RUSD → base units (8 decimals, like CKB). */
const rusd = (n: number): bigint => BigInt(Math.round(n)) * 100_000_000n;

/** Prefix of a channel paid with the node's own CKB: "own:<id>", the id made by the browser for each request. */
export const OWN_REF = "own:";
const OWN_REF_PATTERN = /^own:[a-z0-9]{6,32}$/;
export const isOwnRef = (ref: string): boolean => OWN_REF_PATTERN.test(ref);
export { MAX_OWN_CHANNELS, MIN_OWN_SHARE_CKB };

/** A worker's ref per currency: "worker" for CKB (as it always was), "worker:RUSD" for RUSD. */
export const workerRef = (currency: Currency): string => (currency === "CKB" ? "worker" : `worker:${currency}`);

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
  /** What the platform can still pay into this node over ready channels in the currency (its side less the reserve). */
  platformCanSend: bigint;
  /** What the node can still pay the platform over ready channels in the currency (its side less the reserve). */
  nodeCanSend: bigint;
  temporaryChannelId: string | null;
}

export interface SetupView {
  node: NodeRecord | null;
  connected: boolean;
  /** The channel's currency: the project's for a requester, the one asked for by a worker. */
  currency: Currency;
  /** False for a channel paid with the node's own CKB: the node opens it without a grant. */
  grantNeeded: boolean;
  grant: GrantView | null;
  channel: ChannelView;
  /**
   * A requester's RUSD channel: the node opens it itself to `platform.nodeId`, with `share` RUSD (base units) and RUSD's
   * type script, and needs `ckbNeeded` CKB on chain for its reserve. null: the platform opens the channel.
   */
  selfOpen: { share: bigint; ckbNeeded: bigint; udtTypeScript: ReturnType<typeof udtScriptOf> } | null;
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
 * Spendable amounts over ready channels in `currency` with `peer`. fnn's list_channels balances already leave out each
 * side's reserve (measured on testnet 2026-11-30: a 1,000 + 100 CKB channel lists 900 in all), so they are used as they
 * are. An RUSD channel's reserves are CKB, so its balances are all RUSD that can move.
 */
export function liquidity(
  channels: readonly PlatformChannel[],
  currency: Currency = "CKB",
): { platformCanSend: bigint; nodeCanSend: bigint; ready: PlatformChannel[] } {
  const ready = channels.filter((c) => c.status === "ready" && c.currency === currency);
  return {
    ready,
    platformCanSend: ready.reduce((t, c) => t + c.localBalance, 0n),
    nodeCanSend: ready.reduce((t, c) => t + c.remoteBalance, 0n),
  };
}

/** The currency of a requester ref: its project's (a top-up's project's); CKB for a channel from the node's own CKB. */
function requesterCurrency(ctx: AppContext, ref: string): Currency {
  if (isOwnRef(ref)) return "CKB";
  if (ref.startsWith(TOPUP_REF)) {
    const f = one<{ project_id: string }>(ctx.db, "SELECT project_id FROM fundings WHERE id = ?", ref.slice(TOPUP_REF.length));
    return f ? currencyOf(ctx, f.project_id) : "CKB";
  }
  return currencyOf(ctx, ref);
}

/** The currency of a setup: the worker's choice, or the requester project's. */
export function setupCurrency(ctx: AppContext, purpose: Purpose, ref: string, workerCurrency: Currency = "CKB"): Currency {
  return purpose === "worker" ? workerCurrency : requesterCurrency(ctx, ref);
}

export async function setupView(ctx: AppContext, accountId: string, purpose: Purpose, ref: string, workerCurrency: Currency = "CKB"): Promise<SetupView> {
  const info = await ctx.payments.info();
  const platform = { nodeId: info.nodeId, dialAddrs: ctx.env.platformDialAddrs };
  const currency = setupCurrency(ctx, purpose, ref, workerCurrency);
  if (purpose === "worker") ref = workerRef(currency);
  const node = nodeOf(ctx, accountId);
  const none: ChannelView = { status: "none", channelId: null, platformCanSend: 0n, nodeCanSend: 0n, temporaryChannelId: null };
  const own = purpose === "requester" && isOwnRef(ref);
  const selfOpen =
    purpose === "requester" && currency !== "CKB"
      ? { share: sharesFor(ctx, accountId, purpose, ref).peerShare, ckbNeeded: RUSD_CHANNEL_CKB, udtTypeScript: udtScriptOf(currency) }
      : null;
  if (!node) return { node, connected: false, currency, grantNeeded: !own, grant: null, channel: none, selfOpen, platform };
  // Only a browser node gets a grant; an fnn node pays its share itself.
  const grantNeeded = !own && node.kind === "browser";
  const [connected, channels] = await Promise.all([ctx.payments.isConnected(node.nodeId), ctx.payments.channels(node.nodeId)]);
  const { platformCanSend, nodeCanSend, ready } = liquidity(channels, currency);
  const pending = one<{ temporary_channel_id: string; created_at: number }>(
    ctx.db,
    "SELECT temporary_channel_id, created_at FROM channel_opens WHERE node_id = ? AND purpose = ? AND ref = ? AND status = 'requested' ORDER BY created_at DESC LIMIT 1",
    node.nodeId,
    purpose,
    ref,
  );
  const opening = channels.some((c) => c.status === "opening" && c.currency === currency);
  // A worker needs any ready channel in the currency (the platform pays into it). A requester needs one that can pay this
  // ref's amount: after the first funding its channel holds little more than its reserve, so a top-up needs a new
  // channel. An own channel is ready when the very channel opened for its ref is.
  const ownReady = own
    ? one<{ channel_id: string }>(ctx.db, "SELECT channel_id FROM channel_opens WHERE node_id = ? AND ref = ? AND status = 'ready'", node.nodeId, ref)
    : null;
  const enough = own
    ? !!ownReady && ready.some((c) => c.channelId === ownReady.channel_id)
    : purpose === "worker"
      ? ready.length > 0
      : ready.length > 0 &&
        nodeCanSend >= (currency === "CKB" ? sharesFor(ctx, accountId, purpose, ref).peerShare - REQUESTER_SHARE_EXTRA : requesterNeed(ctx, accountId, ref));
  const channel: ChannelView = enough
    ? { status: "ready", channelId: ownReady?.channel_id ?? ready[0]!.channelId, platformCanSend, nodeCanSend, temporaryChannelId: null }
    : pending
      ? { status: opening ? "opening" : "requested", channelId: null, platformCanSend, nodeCanSend, temporaryChannelId: pending.temporary_channel_id }
      : opening && !own
        ? { ...none, status: "opening" }
        : { ...none, platformCanSend, nodeCanSend };
  return { node, connected, currency, grantNeeded, grant: grantNeeded ? grantRow(ctx, node.nodeId, purpose, ref) : null, channel, selfOpen, platform };
}

/** Prefix of a requester ref for a top-up: "topup:<fundingId>". The first funding's ref is the project id. */
export const TOPUP_REF = "topup:";

/** What a requester's channel must be able to pay, in the project's currency: the budget estimate or the top-up. */
function requesterNeed(ctx: AppContext, accountId: string, ref: string): bigint {
  if (ref.startsWith(TOPUP_REF)) {
    const f = one<{ project_id: string; amount: string; status: string }>(ctx.db, "SELECT project_id, amount, status FROM fundings WHERE id = ?", ref.slice(TOPUP_REF.length));
    if (!f) throw new AppError(404, "not_found", "Top-up not found.");
    requireOwner(ctx, f.project_id, accountId);
    return BigInt(f.amount);
  }
  return budgetEstimate(ctx, requireOwner(ctx, ref, accountId)).total;
}

/**
 * The share the node puts into the channel (in the channel's currency), the platform's share, and the grant (CKB) that
 * lets the node take part. For an RUSD channel the node's on-chain need is its CKB reserve (RUSD_CHANNEL_CKB) plus, for
 * a requester, the RUSD share.
 */
export function sharesFor(
  ctx: AppContext,
  accountId: string,
  purpose: Purpose,
  ref: string,
  workerCurrency: Currency = "CKB",
): { peerShare: bigint; platformShare: bigint; grant: bigint } {
  const currency = setupCurrency(ctx, purpose, ref, workerCurrency);
  if (purpose === "worker") {
    if (currency !== "CKB") return { peerShare: 0n, platformShare: rusd(ctx.env.workerChannelRusd), grant: ckb(ctx.env.rusdReserveGrantCkb) };
    return { peerShare: ckb(ctx.env.workerContributionCkb), platformShare: ckb(ctx.env.workerChannelCkb), grant: ckb(ctx.env.workerGrantCkb) };
  }
  const budget = requesterNeed(ctx, accountId, ref);
  if (currency !== "CKB") {
    // The node opens with at least what the platform's node accepts by itself; the platform puts no RUSD in.
    return { peerShare: budget > RUSD_AUTO_ACCEPT ? budget : RUSD_AUTO_ACCEPT, platformShare: 0n, grant: ckb(ctx.env.rusdReserveGrantCkb) };
  }
  // The requester's share pays the budget (or the top-up) and keeps the reserve; the grant adds the change cell and fees.
  let peerShare = budget + REQUESTER_SHARE_EXTRA;
  let grant = budget + ckb(ctx.env.requesterGrantExtraCkb);
  const max = ckb(ctx.env.requesterGrantMaxCkb);
  if (grant > max) {
    peerShare -= grant - max;
    grant = max;
  }
  return { peerShare, platformShare: ckb(ctx.env.requesterChannelCkb), grant };
}

/** CKB the node must hold on chain before the channel opens: its CKB share plus change, or an RUSD channel's reserve. */
const ckbNeeded = (currency: Currency, peerShare: bigint): bigint => (currency === "CKB" ? peerShare + CHANGE_CELL_AND_FEE : RUSD_CHANNEL_CKB);

function assertEligible(ctx: AppContext, accountId: string, purpose: Purpose, ref: string, currency: Currency): void {
  // Any account with a node may open a channel from its own CKB; the per-node limit is in requestChannel.
  if (purpose === "requester" && isOwnRef(ref)) return;
  if (purpose === "worker") {
    const passed = one<{ n: number }>(
      ctx.db,
      "SELECT COUNT(*) n FROM worker_projects wp JOIN projects p ON p.id = wp.project_id WHERE wp.account_id = ? AND wp.status IN ('active', 'blocked') AND p.currency = ?",
      accountId,
      currency,
    )!.n;
    if (passed === 0) {
      throw new AppError(
        409,
        "not_qualified",
        currency === "CKB"
          ? "Pass a qualification test first: the payout channel is set up for qualified workers."
          : `Pass the qualification test of a project paid in ${currency} first: the ${currency} payout channel is set up for its qualified workers.`,
      );
    }
  } else {
    // Throws unless the account owns the project (or the top-up's project).
    requesterNeed(ctx, accountId, ref);
  }
}

/**
 * Queues the grant; the engine sends it (jobs.ts, sendGrants). One grant per node, purpose and ref, except a refill:
 * once the first grant is spent on a channel that is now closed (the worker cashed out), and the node can no longer
 * fund a new share, it may get another, up to MAX_GRANTS_PER_REF in all. A worker's RUSD channel has its own ref
 * ("worker:RUSD"), so its grant (CKB for the reserve) is separate from the CKB channel's.
 */
export async function requestGrant(
  ctx: AppContext,
  accountId: string,
  purpose: Purpose,
  ref: string,
  opts: { viaApiKey?: boolean; currency?: Currency } = {},
): Promise<GrantView> {
  if (isOwnRef(ref)) throw conflict("no_grant", "A channel paid with your node's own CKB needs no grant.");
  if (opts.viaApiKey) throw forbidden("Grants are for the browser nodes people start on the site, not for API keys. Fund your node's share yourself (testnet faucet).");
  const currency = setupCurrency(ctx, purpose, ref, opts.currency);
  if (purpose === "worker") ref = workerRef(currency);
  assertEligible(ctx, accountId, purpose, ref, currency);
  const node = nodeOf(ctx, accountId);
  if (!node) throw new AppError(409, "no_node", "Start your Fiber node in this browser first.");
  if (node.kind !== "browser" || !node.address) {
    const { peerShare } = sharesFor(ctx, accountId, purpose, ref, currency);
    throw conflict(
      "no_grant",
      `TaskFiber grants CKB only to browser nodes started on the site. Your fnn node pays its own share: ${formatCkb(ckbNeeded(currency, peerShare))} CKB on chain (testnet faucet)${currency === "CKB" ? "" : `, plus ${purpose === "requester" ? `${formatCkb(peerShare)} ${currency}` : `no ${currency}`}`}.`,
    );
  }
  const existing = grantRow(ctx, node.nodeId, purpose, ref);
  const { grant, peerShare } = sharesFor(ctx, accountId, purpose, ref, currency);
  let refill = false;
  if (existing?.status === "confirmed") {
    const channels = await ctx.payments.channels(node.nodeId);
    const usable = channels.some(
      (c) => c.currency === currency && (c.status === "opening" || (c.status === "ready" && (purpose === "worker" ? c.localBalance > 0n : c.remoteBalance > 0n))),
    );
    const balance = await ctx.chain.balanceOf(node.address);
    refill = !usable && balance < ckbNeeded(currency, peerShare);
    if (!refill) return existing;
    if (grantCount(ctx, node.nodeId, purpose, ref) >= MAX_GRANTS_PER_REF) {
      throw new AppError(409, "grant_limit", "This node already received its reserve grants. Fund it with testnet CKB from the faucet to open a new channel.");
    }
  } else if (existing && existing.status !== "failed") return existing;
  const now = ctx.now();
  const baseRef = ref;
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
  logEvent(ctx, "info", "grant.queued", { accountId, ref, data: { purpose, currency, amount: grant, address: node.address, refill } });
  return grantRow(ctx, node.nodeId, purpose, baseRef)!;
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

export interface ChannelRequest {
  temporaryChannelId: string;
  /** What the node accepts with (accept_channel `funding_amount`), in the channel's currency: 0 for a worker's RUSD channel. */
  peerShare: bigint;
  currency: Currency;
  /**
   * The node's fnn accepts this channel by itself (an RUSD channel from 10 RUSD, fnn's testnet whitelist): no
   * accept_channel to send. A node whose whitelist does not auto-accept RUSD sends accept_channel with funding_amount 0.
   */
  autoAccept: boolean;
}

/**
 * Opens the platform's channel to the node: the node must be connected and, for a node with a known address, hold its
 * share plus a change cell on chain (an RUSD channel: its CKB reserve). Answers the temporary channel id the node then
 * accepts with `peerShare`. A request still waiting for its accept is answered again, with the share it was made with,
 * instead of opening a second channel. A channel from the node's own CKB (ref "own:<id>") takes the share the visitor
 * chose (`shareCkb`). A requester's RUSD channel is opened by the requester's node, not here (SetupView.selfOpen).
 */
export async function requestChannel(
  ctx: AppContext,
  accountId: string,
  purpose: Purpose,
  ref: string,
  opts: { shareCkb?: number; currency?: Currency } = {},
): Promise<ChannelRequest> {
  const currency = setupCurrency(ctx, purpose, ref, opts.currency);
  if (purpose === "worker") ref = workerRef(currency);
  assertEligible(ctx, accountId, purpose, ref, currency);
  if (purpose === "requester" && currency !== "CKB") {
    throw conflict(
      "self_open",
      `Your node opens this project's ${currency} channel itself: open_channel to TaskFiber's node with ${currency}'s type script and at least the budget (GET /api/node/setup says how much).`,
    );
  }
  const own = purpose === "requester" && isOwnRef(ref);
  const node = nodeOf(ctx, accountId);
  if (!node) throw new AppError(409, "no_node", "Start your Fiber node first.");
  return oneAtATime(node.nodeId, () => openFor(ctx, accountId, node, purpose, ref, own, currency, opts));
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
  currency: Currency,
  opts: { shareCkb?: number },
): Promise<ChannelRequest> {
  const autoAccept = currency !== "CKB";
  const waiting = one<{ temporary_channel_id: string; peer_amount: string }>(
    ctx.db,
    "SELECT temporary_channel_id, peer_amount FROM channel_opens WHERE node_id = ? AND purpose = ? AND ref = ? AND status = 'requested' AND created_at > ?",
    node.nodeId,
    purpose,
    ref,
    ctx.now() - ACCEPT_TIMEOUT_MS,
  );
  if (waiting) return { temporaryChannelId: waiting.temporary_channel_id, peerShare: BigInt(waiting.peer_amount), currency, autoAccept };
  const { peerShare, platformShare } = own ? ownShares(ctx, opts.shareCkb) : sharesFor(ctx, accountId, purpose, ref, currency);

  const channels = await ctx.payments.channels(node.nodeId);
  const { platformCanSend, nodeCanSend } = liquidity(channels, currency);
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
    if (enough) throw conflict("channel_exists", `Your node already has ${aCurrency(currency)} channel with TaskFiber that is ready.`);
  }
  if (channels.some((c) => c.status === "opening" && !c.awaitingAccept && c.currency === currency)) {
    throw conflict("channel_opening", `${aCurrency(currency).replace(/^a/, "A")} channel with TaskFiber is already being opened.`);
  }
  if (!(await ctx.payments.isConnected(node.nodeId))) throw new AppError(409, "not_connected", "Your node is not connected to TaskFiber's node yet.");
  // A node with a known address (a browser node, or an fnn node registered with its funding lock) must hold its share
  // first, or its accept would fail (spike S1). Without an address there is nothing to check: fnn says so when it accepts.
  if (node.address) {
    const balance = await ctx.chain.balanceOf(node.address);
    const need = ckbNeeded(currency, peerShare);
    if (balance < need) {
      throw new AppError(
        409,
        "fund_first",
        currency === "CKB"
          ? `Your node needs ${formatCkb(need)} CKB on chain first: its share plus ${CHANGE_AND_FEE_CKB} CKB for the change and the fee (it has ${formatCkb(balance)} CKB).`
          : `Your node needs ${formatCkb(need)} CKB on chain first for its side of ${aCurrency(currency)} channel: about ${UDT_RESERVE_CKB} CKB of reserve plus ${CHANGE_AND_FEE_CKB} CKB for the change and the fee (it has ${formatCkb(balance)} CKB). It needs no ${currency}.`,
      );
    }
  }
  let temporaryChannelId: string;
  try {
    ({ temporaryChannelId } = await ctx.payments.openChannel({ peer: node.nodeId, amount: platformShare, currency }));
  } catch (error) {
    if (currency === "CKB") throw error;
    // fnn cannot fund it: most likely the platform's node holds too little RUSD on chain. The operator needs to know.
    logEvent(ctx, "error", "channel.platform_cannot_fund", { accountId, ref, data: { currency, amount: platformShare, error: error instanceof Error ? error.message : String(error) } });
    throw new AppError(503, "platform_liquidity", `TaskFiber's node cannot open ${aCurrency(currency)} channel right now. Try again later; TaskFiber has been told.`);
  }
  const now = ctx.now();
  run(
    ctx.db,
    "INSERT INTO channel_opens (id, account_id, node_id, purpose, ref, platform_amount, peer_amount, temporary_channel_id, status, currency, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?)",
    newId("chn"),
    accountId,
    node.nodeId,
    purpose,
    ref,
    platformShare.toString(),
    peerShare.toString(),
    temporaryChannelId,
    currency,
    now,
    now,
  );
  logEvent(ctx, "info", "channel.requested", { accountId, ref, data: { purpose, currency, temporaryChannelId, platformShare, peerShare } });
  return { temporaryChannelId, peerShare, currency, autoAccept };
}

export function openChannelRequests(
  ctx: AppContext,
): { id: string; nodeId: string; temporaryChannelId: string; createdAt: number; accountId: string; currency: Currency }[] {
  return all<{ id: string; node_id: string; temporary_channel_id: string; created_at: number; account_id: string; currency: Currency }>(
    ctx.db,
    "SELECT id, node_id, temporary_channel_id, created_at, account_id, currency FROM channel_opens WHERE status = 'requested'",
  ).map((r) => ({ id: r.id, nodeId: r.node_id, temporaryChannelId: r.temporary_channel_id, createdAt: r.created_at, accountId: r.account_id, currency: r.currency }));
}
