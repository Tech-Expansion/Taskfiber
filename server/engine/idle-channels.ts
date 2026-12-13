import type { AppContext } from "../context";
import { all, one, run } from "../db/db";
import { logEvent } from "../util";

/**
 * Closes the worker channels nobody uses, so the platform's side of each (WORKER_CHANNEL_CKB, 500 CKB by default) comes
 * back instead of staying locked with a worker who left. Same rules as the CKBolt hub's idle close (ckbolt-hub
 * docs/mainnet-design.md, section 2), with TaskFiber's own records as the activity:
 * - idle: no payout and no batch for WORKER_CHANNEL_IDLE_DAYS (counted from the channel's ready time at the earliest);
 * - never while the worker has an open batch or a payout not yet settled (the uncollected ones are voided after a day);
 * - cooperatively while the worker's node is connected; by force when it is not, since a browser node that is not
 *   connected is usually gone. Either way the worker's balance goes to its own address on chain;
 * - at most IDLE_CLOSES_PER_PASS per pass, the longest idle first.
 * The grant the worker received is not recovered: it was spent on the worker's share, which goes back to the worker.
 * A worker who comes back asks for a new channel (the page does it on its own), paid from that returned share.
 */

export const DAY_MS = 86_400_000;
/** Most channels one pass closes. */
export const IDLE_CLOSES_PER_PASS = 3;
/** How often the engine looks for idle channels: idle time counts in days, so a rarer check only delays a close. */
export const IDLE_CHECK_EVERY_MS = 10 * 60_000;

interface Candidate {
  id: string;
  accountId: string;
  nodeId: string;
  channelId: string;
  lastActiveAt: number;
}

/** When the account last had a batch or a payout, or the channel became ready, whichever is latest. */
function lastActive(ctx: AppContext, accountId: string, readyAt: number): number {
  const payout = one<{ at: number | null }>(ctx.db, "SELECT MAX(COALESCE(paid_at, created_at)) at FROM transfers WHERE account_id = ? AND kind = 'payout'", accountId)!.at;
  const batch = one<{ at: number | null }>(ctx.db, "SELECT MAX(issued_at) at FROM batches WHERE account_id = ?", accountId)!.at;
  return Math.max(readyAt, payout ?? 0, batch ?? 0);
}

/** An open batch or a payout still on its way needs the channel. */
function busy(ctx: AppContext, accountId: string): boolean {
  return !!(
    one(ctx.db, "SELECT 1 FROM batches WHERE account_id = ? AND status = 'open' AND expires_at > ?", accountId, ctx.now()) ||
    one(ctx.db, "SELECT 1 FROM transfers WHERE account_id = ? AND kind = 'payout' AND status IN ('awaiting_invoice', 'ready', 'sending')", accountId)
  );
}

const markClosed = (ctx: AppContext, id: string, reason: string) =>
  run(ctx.db, "UPDATE channel_opens SET closed_at = ?, close_reason = ?, updated_at = ? WHERE id = ?", ctx.now(), reason, ctx.now(), id);

/** One pass: closes up to IDLE_CLOSES_PER_PASS idle worker channels. Answers how many it closed. */
export async function closeIdleWorkerChannels(ctx: AppContext): Promise<number> {
  const idleMs = ctx.env.workerChannelIdleDays * DAY_MS;
  if (!(idleMs > 0)) return 0;
  const rows = all<{ id: string; account_id: string; node_id: string; channel_id: string; updated_at: number }>(
    ctx.db,
    "SELECT id, account_id, node_id, channel_id, updated_at FROM channel_opens WHERE purpose = 'worker' AND status = 'ready' AND channel_id IS NOT NULL AND closed_at IS NULL",
  );
  const due: Candidate[] = rows
    .map((r) => ({ id: r.id, accountId: r.account_id, nodeId: r.node_id, channelId: r.channel_id, lastActiveAt: lastActive(ctx, r.account_id, r.updated_at) }))
    .filter((c) => ctx.now() - c.lastActiveAt >= idleMs && !busy(ctx, c.accountId))
    .sort((a, b) => a.lastActiveAt - b.lastActiveAt);

  let closed = 0;
  for (const c of due) {
    if (closed >= IDLE_CLOSES_PER_PASS) break;
    const channel = (await ctx.payments.channels(c.nodeId)).find((ch) => ch.channelId === c.channelId);
    if (!channel || channel.status !== "ready") {
      // The worker closed it (Cash out), or fnn no longer lists it: nothing to close, and no reason to look again.
      markClosed(ctx, c.id, channel ? `found ${channel.status}` : "no longer listed");
      continue;
    }
    const force = !(await ctx.payments.isConnected(c.nodeId));
    try {
      await ctx.payments.closeChannel(c.channelId, { force });
    } catch (error) {
      logEvent(ctx, "warn", "channel.idle_close_failed", { accountId: c.accountId, ref: c.id, data: { channelId: c.channelId, force, error: error instanceof Error ? error.message : String(error) } });
      continue;
    }
    markClosed(ctx, c.id, force ? "idle, force-closed (node offline)" : "idle, closed cooperatively");
    logEvent(ctx, "info", "channel.idle_closed", {
      accountId: c.accountId,
      ref: c.id,
      data: {
        channelId: c.channelId,
        currency: channel.currency,
        force,
        idleDays: Math.floor((ctx.now() - c.lastActiveAt) / DAY_MS),
        platformBalance: channel.localBalance,
        nodeBalance: channel.remoteBalance,
      },
    });
    closed++;
  }
  return closed;
}

const LAST_CHECK = Symbol.for("taskfiber.idleChannelCheck");

/** The engine's job: a pass every IDLE_CHECK_EVERY_MS (on globalThis, as Next.js may load this module more than once). */
export async function idleChannelJob(ctx: AppContext): Promise<void> {
  const g = globalThis as { [LAST_CHECK]?: number };
  if (g[LAST_CHECK] !== undefined && ctx.now() - g[LAST_CHECK] < IDLE_CHECK_EVERY_MS) return;
  g[LAST_CHECK] = ctx.now();
  await closeIdleWorkerChannels(ctx);
}
