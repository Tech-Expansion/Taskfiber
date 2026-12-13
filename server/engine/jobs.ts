import type { AppContext } from "../context";
import { all, one, run, tx } from "../db/db";
import { aCurrency } from "../domain/assets";
import { SHANNONS_PER_CKB } from "../domain/money";
import { nodeOf } from "../services/accounts";
import { ACCEPT_TIMEOUT_MS, liquidity, openChannelRequests } from "../services/nodes";
import { closeExpired, escrow, getProject, ledgerWrite } from "../services/projects";
import { markPaid, toTransfer, TRANSFER_SELECT, transfersOf, type Transfer } from "../services/transfers";
import { webhookJob } from "../services/webhooks";
import { applyFinalization, expireBatch, settleWaitingItems } from "../services/work";
import { idleChannelJob } from "./idle-channels";
import { logEvent, newId } from "../util";
import type { OutgoingPayment } from "../payments/port";

/**
 * The engine's jobs. Each one is idempotent and re-reads the state it acts on (from SQLite and from fnn), so a crash or
 * restart between two steps is safe: the next tick picks up where the last one stopped. engine.ts runs them in turn.
 */

/* ------------------------------------------------------------------------------------------------ Fundings */

/** Credits paid funding invoices to the project's escrow (get_invoice); an unpaid invoice past its expiry is closed. */
export async function watchFundings(ctx: AppContext): Promise<void> {
  const open = all<{ id: string; project_id: string; amount: string; payment_hash: string; expires_at: number }>(ctx.db, "SELECT * FROM fundings WHERE status = 'open'");
  for (const f of open) {
    const state = await ctx.payments.invoiceState(f.payment_hash);
    if (state === "Paid") {
      tx(ctx.db, () => {
        if (run(ctx.db, "UPDATE fundings SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'open'", ctx.now(), f.id) === 0) return;
        ledgerWrite(ctx, f.project_id, "funding", BigInt(f.amount), f.id);
        run(ctx.db, "UPDATE projects SET status = 'active', updated_at = ? WHERE id = ? AND status = 'funding'", ctx.now(), f.project_id);
      });
      logEvent(ctx, "info", "funding.paid", { projectId: f.project_id, ref: f.id, data: { amount: BigInt(f.amount), paymentHash: f.payment_hash } });
    } else if (state === "Expired" || state === "Cancelled" || (state !== "Received" && f.expires_at < ctx.now() - 60_000)) {
      run(ctx.db, "UPDATE fundings SET status = 'expired' WHERE id = ? AND status = 'open'", f.id);
    }
  }
}

/* ------------------------------------------------------------------------------------------------ Grants */

const GRANTS_PER_TX = 20;
const GRANT_RETRY_MS = 30_000;
const GRANT_LOST_MS = 20 * 60_000;

/**
 * Sends queued grants, several per transaction, one transaction at a time: the next waits until the last is committed,
 * so two transactions never pick the same wallet cells.
 */
export async function sendGrants(ctx: AppContext): Promise<void> {
  const sent = all<{ id: string; tx_hash: string; updated_at: number; account_id: string }>(ctx.db, "SELECT id, tx_hash, updated_at, account_id FROM grants WHERE status = 'sent'");
  let waiting = false;
  for (const g of sent) {
    const state = await ctx.chain.txState(g.tx_hash);
    if (state === "committed") {
      run(ctx.db, "UPDATE grants SET status = 'confirmed', updated_at = ? WHERE id = ?", ctx.now(), g.id);
      logEvent(ctx, "info", "grant.confirmed", { accountId: g.account_id, ref: g.id, data: { txHash: g.tx_hash } });
    } else if (state === "rejected" || (state === "unknown" && g.updated_at < ctx.now() - GRANT_LOST_MS)) {
      run(ctx.db, "UPDATE grants SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", `transaction ${state}`, ctx.now(), g.id);
      logEvent(ctx, "error", "grant.failed", { accountId: g.account_id, ref: g.id, data: { txHash: g.tx_hash, state } });
    } else waiting = true;
  }
  if (waiting) return;

  const queued = all<{ id: string; address: string; amount: string; account_id: string }>(
    ctx.db,
    "SELECT id, address, amount, account_id FROM grants WHERE status = 'queued' AND (error IS NULL OR updated_at < ?) ORDER BY created_at LIMIT ?",
    ctx.now() - GRANT_RETRY_MS,
    GRANTS_PER_TX,
  );
  if (queued.length === 0) return;
  const day = one<{ total: string | null }>(ctx.db, "SELECT SUM(CAST(amount AS INTEGER)) total FROM grants WHERE status IN ('sent', 'confirmed') AND updated_at > ?", ctx.now() - 86_400_000);
  let budget = BigInt(ctx.env.grantDailyCapCkb) * SHANNONS_PER_CKB - BigInt(day?.total ?? 0);
  const batch = queued.filter((g) => {
    const amount = BigInt(g.amount);
    if (amount > budget) return false;
    budget -= amount;
    return true;
  });
  if (batch.length === 0) {
    for (const g of queued) run(ctx.db, "UPDATE grants SET error = ?, updated_at = ? WHERE id = ?", "the platform's daily grant limit is reached", ctx.now(), g.id);
    logEvent(ctx, "warn", "grant.daily_cap", { data: { queued: queued.length } });
    return;
  }
  try {
    const { txHash } = await ctx.chain.sendGrants(batch.map((g) => ({ address: g.address, amount: BigInt(g.amount) })));
    const now = ctx.now();
    for (const g of batch) run(ctx.db, "UPDATE grants SET status = 'sent', tx_hash = ?, error = NULL, updated_at = ? WHERE id = ?", txHash, now, g.id);
    logEvent(ctx, "info", "grant.sent", { data: { txHash, grants: batch.length, total: batch.reduce((t, g) => t + BigInt(g.amount), 0n) } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    for (const g of batch) run(ctx.db, "UPDATE grants SET error = ?, updated_at = ? WHERE id = ?", message.slice(0, 500), ctx.now(), g.id);
    logEvent(ctx, "error", "grant.send_failed", { data: { error: message } });
  }
}

/* ------------------------------------------------------------------------------------------------ Channels */

/** A channel accepted but not ready after this long is given up (funding stuck). */
const CHANNEL_READY_TIMEOUT_MS = 60 * 60_000;

/**
 * A requested channel the platform's node no longer lists at all (neither waiting for the accept, nor opening, nor
 * ready) after this long was aborted by fnn: given up at once, so the node asks for a new one instead of waiting
 * ACCEPT_TIMEOUT_MS. Seen on 2026-12-02 with two channels opened at once: the second's funding found no spendable cell
 * (the first's change was not confirmed yet) and fnn closed it with FUNDING_ABORTED.
 */
export const ABORTED_CHANNEL_GRACE_MS = 60_000;

/** Projects past their close date stop taking work and close (then closeProjects refunds what is left). */
export async function closeExpiredProjects(ctx: AppContext): Promise<void> {
  closeExpired(ctx);
}

/** Marks requested channels ready once the node accepted and the funding confirmed; gives up on unanswered ones. */
export async function watchChannels(ctx: AppContext): Promise<void> {
  const linked = new Set(all<{ channel_id: string }>(ctx.db, "SELECT channel_id FROM channel_opens WHERE channel_id IS NOT NULL").map((r) => r.channel_id));
  for (const req of openChannelRequests(ctx)) {
    const channels = await ctx.payments.channels(req.nodeId);
    // While this request's own channel still waits for the node's accept, a ready channel of the node belongs to
    // another request: linking it here would mark that one aborted (found by the independent review, 2026-12-07).
    const unaccepted = channels.find((c) => c.channelId === req.temporaryChannelId && c.awaitingAccept);
    const ready = unaccepted ? undefined : channels.find((c) => c.status === "ready" && c.currency === req.currency && !linked.has(c.channelId));
    const age = ctx.now() - req.createdAt;
    if (ready) {
      linked.add(ready.channelId);
      run(ctx.db, "UPDATE channel_opens SET status = 'ready', channel_id = ?, updated_at = ? WHERE id = ?", ready.channelId, ctx.now(), req.id);
      logEvent(ctx, "info", "channel.ready", { accountId: req.accountId, ref: req.id, data: { channelId: ready.channelId, localBalance: ready.localBalance } });
      continue;
    }
    const opening = channels.some((c) => c.status === "opening" && !c.awaitingAccept && c.currency === req.currency);
    if (!unaccepted && !opening && age > ABORTED_CHANNEL_GRACE_MS) {
      run(ctx.db, "UPDATE channel_opens SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", "the platform's node aborted the channel", ctx.now(), req.id);
      logEvent(ctx, "warn", "channel.aborted", { accountId: req.accountId, ref: req.id });
      continue;
    }
    if ((unaccepted || !opening) && age > ACCEPT_TIMEOUT_MS) {
      if (unaccepted) await ctx.payments.abandonChannel(req.temporaryChannelId).catch(() => undefined);
      run(ctx.db, "UPDATE channel_opens SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", "the node did not accept the channel in time", ctx.now(), req.id);
      logEvent(ctx, "warn", "channel.not_accepted", { accountId: req.accountId, ref: req.id });
    } else if (age > CHANNEL_READY_TIMEOUT_MS) {
      run(ctx.db, "UPDATE channel_opens SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", "the channel did not become ready in time", ctx.now(), req.id);
      logEvent(ctx, "warn", "channel.stuck", { accountId: req.accountId, ref: req.id });
    }
  }
}

/* ------------------------------------------------------------------------------------------------ Transfers */

/** Retry delays after a failed payment: 5 s, 30 s, 2 min, 10 min, then every 30 min. */
export const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000, 1_800_000] as const;
const OFFLINE_RECHECK_MS = 10_000;
const INFLIGHT_RECHECK_MS = 1_000;
/** An invoice this close to expiry is dropped and the payee's node asked for a new one. */
const INVOICE_MARGIN_MS = 2 * 60_000;

/** Routing fee limit: 1% of the amount, at least 0.001 (CKB or RUSD). Direct channels cost nothing (spikes S1, S5). */
export const maxRoutingFee = (amount: bigint): bigint => {
  const pct = amount / 100n;
  return pct > 100_000n ? pct : 100_000n;
};

const retryDelay = (attempts: number): number => RETRY_DELAYS_MS[Math.min(attempts, RETRY_DELAYS_MS.length) - 1] ?? RETRY_DELAYS_MS[0];

function setTransfer(ctx: AppContext, id: string, fields: Record<string, unknown>): void {
  const keys = Object.keys(fields);
  run(ctx.db, `UPDATE transfers SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...keys.map((k) => fields[k]), ctx.now(), id);
}

/**
 * Pays ready payouts and refunds (send_payment with tlc_expiry_limit, max_fee_amount) and follows payments in flight
 * (get_payment). Never pays a hash twice: CKBolt's payInvoice reads get_payment first, and a transport error moves the
 * transfer to `sending`, where only get_payment decides what happens next.
 */
export function sendTransfers(ctx: AppContext): Promise<void> {
  // One run at a time per process: the engine loop and the API (which kicks a payout the moment its invoice arrives)
  // share this lock. On globalThis, because Next.js may load this module more than once.
  const lock = (globalThis as { [TRANSFERS_LOCK]?: { run: Promise<void> | null; again: boolean } })[TRANSFERS_LOCK] ??= { run: null, again: false };
  if (lock.run) {
    lock.again = true;
    return lock.run;
  }
  lock.run = (async () => {
    do {
      lock.again = false;
      await sendDueTransfers(ctx);
    } while (lock.again);
  })().finally(() => {
    lock.run = null;
  });
  return lock.run;
}

const TRANSFERS_LOCK = Symbol.for("taskfiber.transfers");

async function sendDueTransfers(ctx: AppContext): Promise<void> {
  const due = all<Parameters<typeof toTransfer>[0]>(
    ctx.db,
    `${TRANSFER_SELECT} WHERE t.status IN ('ready', 'sending') AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= ?) ORDER BY t.created_at LIMIT 20`,
    ctx.now(),
  ).map(toTransfer);
  for (const t of due) {
    try {
      if (t.status === "sending") await followPayment(ctx, t);
      else await startPayment(ctx, t);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setTransfer(ctx, t.id, { status: "sending", last_error: message.slice(0, 500), next_attempt_at: ctx.now() + RETRY_DELAYS_MS[0] });
      logEvent(ctx, "error", `${t.kind}.error`, { projectId: t.projectId, accountId: t.accountId, ref: t.id, data: { error: message } });
    }
  }
}

async function startPayment(ctx: AppContext, t: Transfer): Promise<void> {
  if (!t.invoice || !t.paymentHash) {
    setTransfer(ctx, t.id, { status: "awaiting_invoice" });
    return;
  }
  if (t.invoiceExpiresAt !== null && t.invoiceExpiresAt < ctx.now() + INVOICE_MARGIN_MS) {
    setTransfer(ctx, t.id, { status: "awaiting_invoice", invoice: null, invoice_expires_at: null, payment_hash: null, last_error: "the invoice expired; waiting for a new one" });
    logEvent(ctx, "info", `${t.kind}.invoice_expired`, { projectId: t.projectId, accountId: t.accountId, ref: t.id });
    return;
  }
  const node = nodeOf(ctx, t.accountId);
  if (!node || !(await ctx.payments.isConnected(node.nodeId))) {
    setTransfer(ctx, t.id, { last_error: "the payee's node is offline", next_attempt_at: ctx.now() + OFFLINE_RECHECK_MS });
    return;
  }
  const { platformCanSend } = liquidity(await ctx.payments.channels(node.nodeId), t.currency);
  if (platformCanSend < t.amount) {
    setTransfer(ctx, t.id, { last_error: `waiting for ${aCurrency(t.currency)} channel with enough capacity`, next_attempt_at: ctx.now() + OFFLINE_RECHECK_MS });
    return;
  }
  setTransfer(ctx, t.id, { attempts: t.attempts + 1 });
  const result = await ctx.payments.pay({
    invoice: t.invoice,
    maxFee: maxRoutingFee(t.amount),
    tlcExpiryLimitMs: ctx.env.payoutTlcExpiryLimitMinutes * 60_000,
  });
  logEvent(ctx, "info", `${t.kind}.sent`, { projectId: t.projectId, accountId: t.accountId, ref: t.id, data: { paymentHash: t.paymentHash, state: result.state } });
  // A direct-channel payment settles in about 150 ms (spike S5): follow it briefly here instead of waiting for a tick.
  let current = result;
  for (let i = 0; i < 15 && (current.state === "Created" || current.state === "Inflight"); i++) {
    await new Promise((r) => setTimeout(r, 200));
    current = (await ctx.payments.payment(t.paymentHash)) ?? current;
  }
  settle(ctx, { ...t, attempts: t.attempts + 1 }, current);
}

async function followPayment(ctx: AppContext, t: Transfer): Promise<void> {
  if (!t.paymentHash) {
    setTransfer(ctx, t.id, { status: "awaiting_invoice" });
    return;
  }
  const result = await ctx.payments.payment(t.paymentHash);
  if (!result) {
    // The node never started it (a send_payment whose answer was lost before it began): pay again.
    setTransfer(ctx, t.id, { status: "ready", next_attempt_at: ctx.now() });
    return;
  }
  settle(ctx, t, result);
}

function settle(ctx: AppContext, t: Transfer, result: OutgoingPayment): void {
  if (result.state === "Success") {
    if (!result.preimage) {
      setTransfer(ctx, t.id, { status: "sending", last_error: "paid, waiting for the preimage", next_attempt_at: ctx.now() + RETRY_DELAYS_MS[0] });
      return;
    }
    markPaid(ctx, t, result.preimage, result.fee);
  } else if (result.state === "Failed") {
    const attempts = Math.max(t.attempts, 1);
    setTransfer(ctx, t.id, { status: "ready", last_error: result.error ?? "payment failed", next_attempt_at: ctx.now() + retryDelay(attempts) });
    logEvent(ctx, "warn", `${t.kind}.failed`, { projectId: t.projectId, accountId: t.accountId, ref: t.id, data: { error: result.error, attempts } });
  } else {
    setTransfer(ctx, t.id, { status: "sending", next_attempt_at: ctx.now() + INFLIGHT_RECHECK_MS });
  }
}

/* ------------------------------------------------------------------------------------------------ Batches */

export function expireBatches(ctx: AppContext): void {
  const stale = all<{ id: string }>(ctx.db, "SELECT id FROM batches WHERE status = 'open' AND expires_at < ?", ctx.now());
  for (const b of stale) expireBatch(ctx, b.id);
}

/** A payout nobody collects within this time is voided. */
export const UNCOLLECTED_PAYOUT_MS = 24 * 3_600_000;

/**
 * Voids payouts that waited a day for the worker's node (no invoice, or the node never came online to be paid): the
 * batch's labels stop counting, its items go back to the queue for other workers, and its reservation returns to the
 * escrow. A payout in flight (`sending`) is never voided: only get_payment can say how it ended.
 */
export function voidUncollectedPayouts(ctx: AppContext): void {
  const stale = all<{ id: string; batch_id: string; project_id: string; account_id: string; status: string }>(
    ctx.db,
    "SELECT id, batch_id, project_id, account_id, status FROM transfers WHERE kind = 'payout' AND status IN ('awaiting_invoice', 'ready') AND created_at < ?",
    ctx.now() - UNCOLLECTED_PAYOUT_MS,
  );
  for (const t of stale) {
    tx(ctx.db, () => {
      const changed = run(
        ctx.db,
        "UPDATE transfers SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ? AND status IN ('awaiting_invoice', 'ready')",
        "voided: not collected within 24 hours",
        ctx.now(),
        t.id,
      );
      if (changed === 0) return;
      run(ctx.db, "UPDATE labels SET valid = 0 WHERE batch_id = ?", t.batch_id);
      const b = one<{ reserved: string }>(ctx.db, "SELECT reserved FROM batches WHERE id = ?", t.batch_id);
      if (b) ledgerWrite(ctx, t.project_id, "release", BigInt(b.reserved), t.batch_id);
      const project = getProject(ctx, t.project_id);
      const items = all<{ item_id: string }>(ctx.db, "SELECT item_id FROM batch_items WHERE batch_id = ? AND is_gold = 0", t.batch_id);
      for (const i of items) applyFinalization(ctx, project, i.item_id);
    });
    logEvent(ctx, "warn", "payout.voided", { projectId: t.project_id, accountId: t.account_id, ref: t.id, data: { batchId: t.batch_id } });
  }
}

/* ------------------------------------------------------------------------------------------------ Closing */

/**
 * A closing project: once no batch is open, items still waiting for a worker are settled from the labels they have
 * (work.ts, settleWaitingItems), and the unspent budget goes back as one refund (the requester's node makes the
 * invoice). Payouts still unpaid keep their reservation; once everything is paid and nothing is left, it is closed.
 */
export function closeProjects(ctx: AppContext): void {
  const closing = all<{ id: string; requester_id: string }>(ctx.db, "SELECT id, requester_id FROM projects WHERE status = 'closing'");
  for (const p of closing) {
    tx(ctx.db, () => {
      const openBatches = one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM batches WHERE project_id = ? AND status = 'open'", p.id)!.n;
      if (openBatches > 0) return;
      settleWaitingItems(ctx, p.id);
      const inFlight = transfersOf(ctx, { projectId: p.id, status: ["awaiting_invoice", "ready", "sending"] });
      if (inFlight.some((t) => t.kind === "refund")) return;
      const { available } = escrow(ctx, p.id);
      if (available > 0n) {
        const id = newId("rfd");
        const now = ctx.now();
        run(
          ctx.db,
          "INSERT INTO transfers (id, kind, project_id, account_id, amount, fee, status, created_at, updated_at) VALUES (?, 'refund', ?, ?, ?, '0', 'awaiting_invoice', ?, ?)",
          id,
          p.id,
          p.requester_id,
          available.toString(),
          now,
          now,
        );
        logEvent(ctx, "info", "refund.created", { projectId: p.id, accountId: p.requester_id, ref: id, data: { amount: available } });
        return;
      }
      if (inFlight.length === 0) {
        run(ctx.db, "UPDATE projects SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?", ctx.now(), ctx.now(), p.id);
        logEvent(ctx, "info", "project.closed", { projectId: p.id, accountId: p.requester_id });
      }
    });
  }
}

/** One pass of every job, in an order where each step can use what the previous one changed. */
export async function tick(ctx: AppContext): Promise<void> {
  const jobs: [string, () => Promise<void> | void][] = [
    ["fundings", () => watchFundings(ctx)],
    ["batches", () => expireBatches(ctx)],
    ["uncollected", () => voidUncollectedPayouts(ctx)],
    ["close dates", () => closeExpiredProjects(ctx)],
    ["closing", () => closeProjects(ctx)],
    ["grants", () => sendGrants(ctx)],
    ["channels", () => watchChannels(ctx)],
    ["idle channels", () => idleChannelJob(ctx)],
    ["transfers", () => sendTransfers(ctx)],
    ["webhooks", () => webhookJob(ctx)],
  ];
  for (const [name, job] of jobs) {
    try {
      await job();
      lastFailure.delete(name);
    } catch (error) {
      // A node that is down fails every tick: log the first failure and then once a minute, not every 2 s.
      const message = error instanceof Error ? error.message : String(error);
      const last = lastFailure.get(name);
      if (!last || last.message !== message || ctx.now() - last.at > 60_000) {
        lastFailure.set(name, { message, at: ctx.now() });
        logEvent(ctx, "error", "engine.job_failed", { data: { job: name, error: message } });
      }
    }
  }
}

const lastFailure = new Map<string, { message: string; at: number }>();
