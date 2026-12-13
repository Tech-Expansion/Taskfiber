import type { AppContext } from "../context";
import { all, one } from "../db/db";
import { publicDetails, type PublicDetails } from "../domain/details";
import { notFound } from "../util";
import type { Currency } from "../domain/assets";
import { escrow, getProject, isAssisted, listProjects, type Project } from "./projects";
import { standing, type WorkerStanding } from "./work";

/** Read models for the pages: the worker's project list, the admin overview, the landing page's live numbers. */

export interface WorkerProjectCard {
  id: string;
  title: string;
  taskType: Project["taskType"];
  labelSet: string[];
  instructions: string;
  /** Per label, in `currency`. */
  price: bigint;
  /** What the project pays in: a payout in RUSD needs an RUSD channel to the worker's node. */
  currency: Currency;
  standing: WorkerStanding;
  /** Real items that still want a label and that this worker has not seen. */
  itemsForYou: number;
  /** The project's real items: how many have their final label (or wait for the requester's review), of all. */
  progress: { done: number; total: number };
  createdAt: number;
  openBatchId: string | null;
  batchSize: number;
  /**
   * Requester reputation: who pays, and what they have paid workers so far on TaskFiber: CKB in
   * `paidToWorkers` (as before RUSD), every currency in `paidByCurrency`.
   */
  requester: { name: string; fundedProjects: number; paidToWorkers: bigint; paidByCurrency: Partial<Record<Currency, bigint>>; payouts: number };
  /** What the requester tells workers (no internal note), and the rules they set. */
  details: PublicDetails;
  /** `suggestions`: items show the requester's model's guess, and some guesses on check items are wrong on purpose. */
  rules: { qualificationPass: number; qualificationItems: number; minAccuracy: number; batchMinutes: number; suggestions: boolean };
}

function requesterStats(ctx: AppContext, requesterId: string): WorkerProjectCard["requester"] {
  const name = one<{ name: string }>(ctx.db, "SELECT name FROM accounts WHERE id = ?", requesterId)?.name ?? "—";
  const fundedProjects = one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM projects WHERE requester_id = ? AND status != 'funding'", requesterId)!.n;
  const rows = all<{ currency: Currency; s: number | null; n: number }>(
    ctx.db,
    "SELECT p.currency, SUM(CAST(t.amount AS INTEGER)) s, COUNT(*) n FROM transfers t JOIN projects p ON p.id = t.project_id WHERE p.requester_id = ? AND t.kind = 'payout' AND t.status = 'paid' GROUP BY p.currency",
    requesterId,
  );
  const paidByCurrency: Partial<Record<Currency, bigint>> = {};
  for (const r of rows) paidByCurrency[r.currency] = BigInt(r.s ?? 0);
  return { name, fundedProjects, paidToWorkers: paidByCurrency.CKB ?? 0n, paidByCurrency, payouts: rows.reduce((t, r) => t + r.n, 0) };
}

/**
 * Active projects with the worker's standing on each: the public ones, and the unlisted ones this worker joined through
 * their link (a qualification test started). Other unlisted projects are left out: their link still works. The joined
 * ones must be here, or the Work pages would not list them under "Your projects" nor set up a payout channel for them.
 */
export function workerProjects(ctx: AppContext, accountId: string): WorkerProjectCard[] {
  const joined = new Set(all<{ project_id: string }>(ctx.db, "SELECT project_id FROM qualifications WHERE account_id = ?", accountId).map((r) => r.project_id));
  return listProjects(ctx, { status: ["active"] })
    .filter((p) => p.requesterId !== accountId && (p.details.visibility === "public" || joined.has(p.id)))
    .map((p) => card(ctx, accountId, p));
}

/** One project for its page, by id: how an unlisted project's link opens. Active projects only. */
export function workerProject(ctx: AppContext, accountId: string, projectId: string): WorkerProjectCard {
  const p = getProject(ctx, projectId);
  if (p.status !== "active" || p.requesterId === accountId) throw notFound("Project");
  return card(ctx, accountId, p);
}

function card(ctx: AppContext, accountId: string, p: Project): WorkerProjectCard {
  const itemsForYou = one<{ n: number }>(
    ctx.db,
    `SELECT COUNT(*) n FROM items i WHERE i.project_id = ? AND i.is_gold = 0 AND i.state = 'open'
     AND NOT EXISTS (SELECT 1 FROM exposures e WHERE e.account_id = ? AND e.item_id = i.id)`,
    p.id,
    accountId,
  )!.n;
  const open = one<{ id: string }>(ctx.db, "SELECT id FROM batches WHERE project_id = ? AND account_id = ? AND status = 'open' AND expires_at > ?", p.id, accountId, ctx.now());
  const progress = one<{ done: number | null; total: number }>(
    ctx.db,
    "SELECT SUM(state != 'open') done, COUNT(*) total FROM items WHERE project_id = ? AND is_gold = 0",
    p.id,
  )!;
  return {
    id: p.id,
    title: p.title,
    taskType: p.taskType,
    labelSet: p.labelSet,
    instructions: p.instructions,
    price: p.price,
    currency: p.currency,
    standing: standing(ctx, accountId, p.id),
    itemsForYou,
    progress: { done: progress.done ?? 0, total: progress.total },
    createdAt: p.createdAt,
    openBatchId: open?.id ?? null,
    batchSize: p.settings.batchSize,
    requester: requesterStats(ctx, p.requesterId),
    details: publicDetails(p.details),
    rules: {
      qualificationPass: p.settings.qualificationPass,
      qualificationItems: p.settings.qualificationItems,
      minAccuracy: p.settings.minAccuracy,
      batchMinutes: Math.round(p.settings.batchTtlMs / 60_000),
      suggestions: isAssisted(ctx, p.id),
    },
  };
}

/** A project the account has worked on (qualification taken), for the dashboard: open, closed or paused alike. */
export interface MyWorkRow {
  projectId: string;
  title: string;
  taskType: Project["taskType"];
  projectStatus: Project["status"];
  standing: WorkerStanding;
  batchesPassed: number;
  batchesFailed: number;
  /** Paid to the account for this project's batches, in `currency`. */
  earned: bigint;
  currency: Currency;
  lastActiveAt: number;
}

export function myWork(ctx: AppContext, accountId: string): MyWorkRow[] {
  const rows = all<{ project_id: string; title: string; task_type: Project["taskType"]; status: Project["status"]; currency: Currency; started_at: number }>(
    ctx.db,
    `SELECT q.project_id, p.title, p.task_type, p.status, p.currency, q.started_at FROM qualifications q JOIN projects p ON p.id = q.project_id
     WHERE q.account_id = ? ORDER BY q.started_at DESC`,
    accountId,
  );
  return rows.map((r) => {
    const b = one<{ passed: number | null; failed: number | null; last: number | null }>(
      ctx.db,
      "SELECT SUM(status = 'passed') passed, SUM(status = 'failed') failed, MAX(COALESCE(submitted_at, issued_at)) last FROM batches WHERE account_id = ? AND project_id = ?",
      accountId,
      r.project_id,
    )!;
    const paid = one<{ s: number | null }>(
      ctx.db,
      "SELECT SUM(CAST(amount AS INTEGER)) s FROM transfers WHERE kind = 'payout' AND status = 'paid' AND account_id = ? AND project_id = ?",
      accountId,
      r.project_id,
    )!;
    return {
      projectId: r.project_id,
      title: r.title,
      taskType: r.task_type,
      projectStatus: r.status,
      standing: standing(ctx, accountId, r.project_id),
      batchesPassed: b.passed ?? 0,
      batchesFailed: b.failed ?? 0,
      earned: BigInt(paid.s ?? 0),
      currency: r.currency,
      lastActiveAt: Math.max(r.started_at, b.last ?? 0),
    };
  });
}

export interface PublicStats {
  payoutsPaid: number;
  /** CKB paid out to workers. */
  ckbPaid: bigint;
  /** RUSD paid out to workers. */
  rusdPaid: bigint;
  labelsPaid: number;
  workersBlocked: number;
  medianPayoutMs: number | null;
  projects: number;
}

/** Live numbers for the landing page: all from this deployment's database, on CKB testnet. */
export function publicStats(ctx: AppContext): PublicStats {
  const paid = all<{ amount: string; ms: number }>(
    ctx.db,
    `SELECT t.amount, t.paid_at - b.submitted_at ms FROM transfers t JOIN batches b ON b.id = t.batch_id
     WHERE t.kind = 'payout' AND t.status = 'paid' ORDER BY t.paid_at DESC LIMIT 500`,
  );
  const times = paid.map((p) => p.ms).filter((m) => m >= 0).sort((a, b) => a - b);
  return {
    payoutsPaid: one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM transfers WHERE kind = 'payout' AND status = 'paid'")!.n,
    ckbPaid: paidIn(ctx, "CKB"),
    rusdPaid: paidIn(ctx, "RUSD"),
    labelsPaid: one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM labels l JOIN transfers t ON t.batch_id = l.batch_id WHERE l.valid = 1 AND t.status = 'paid'")!.n,
    workersBlocked: one<{ n: number }>(ctx.db, "SELECT COUNT(DISTINCT account_id) n FROM worker_projects WHERE status = 'blocked'")!.n,
    medianPayoutMs: times.length ? times[Math.floor(times.length / 2)]! : null,
    projects: one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM projects WHERE status != 'funding'")!.n,
  };
}

const paidIn = (ctx: AppContext, currency: Currency): bigint =>
  BigInt(
    one<{ s: number | null }>(
      ctx.db,
      "SELECT SUM(CAST(t.amount AS INTEGER)) s FROM transfers t JOIN projects p ON p.id = t.project_id WHERE t.kind = 'payout' AND t.status = 'paid' AND p.currency = ?",
      currency,
    )!.s ?? 0,
  );

export interface AdminOverview {
  projects: {
    id: string;
    title: string;
    status: string;
    taskType: string;
    currency: Currency;
    requester: string;
    available: bigint;
    funded: bigint;
    spent: bigint;
    items: number;
    final: number;
    needsReview: number;
  }[];
  workers: { accountId: string; name: string; projectId: string; project: string; status: string; accuracy: number | null; tier: string | null; batches: number; flagged: number }[];
  transfers: { id: string; kind: string; account: string; project: string; amount: bigint; currency: Currency; status: string; attempts: number; lastError: string | null; paymentHash: string | null; createdAt: number; paidAt: number | null }[];
  review: { itemId: string; projectId: string; project: string; seq: number }[];
  grants: { id: string; account: string; amount: bigint; status: string; txHash: string | null; error: string | null }[];
  events: { id: number; at: number; level: string; kind: string; projectId: string | null; accountId: string | null; ref: string | null; data: string | null }[];
}

export function adminOverview(ctx: AppContext): AdminOverview {
  const projects = all<{ id: string; title: string; status: string; task_type: string; currency: Currency; requester: string }>(
    ctx.db,
    "SELECT p.id, p.title, p.status, p.task_type, p.currency, a.name requester FROM projects p JOIN accounts a ON a.id = p.requester_id ORDER BY p.created_at DESC",
  ).map((p) => {
    const e = escrow(ctx, p.id);
    const c = one<{ items: number; final: number; review: number }>(
      ctx.db,
      "SELECT SUM(is_gold = 0) items, SUM(is_gold = 0 AND state = 'final') final, SUM(state = 'needs_review') review FROM items WHERE project_id = ?",
      p.id,
    )!;
    return {
      id: p.id,
      title: p.title,
      status: p.status,
      taskType: p.task_type,
      currency: p.currency,
      requester: p.requester,
      available: e.available,
      funded: e.funded,
      spent: e.rewards + e.fees,
      items: c.items ?? 0,
      final: c.final ?? 0,
      needsReview: c.review ?? 0,
    };
  });
  const workers = all<{ account_id: string; name: string; project_id: string; title: string; status: string; accuracy: number | null; tier: string | null; batches: number; flagged: number }>(
    ctx.db,
    `SELECT wp.account_id, a.name, wp.project_id, p.title, wp.status, wp.accuracy, wp.tier,
       (SELECT COUNT(*) FROM batches b WHERE b.account_id = wp.account_id AND b.project_id = wp.project_id AND b.status IN ('passed', 'failed')) batches,
       (SELECT COUNT(*) FROM batches b WHERE b.account_id = wp.account_id AND b.project_id = wp.project_id AND b.flags IS NOT NULL AND b.flags != '[]') flagged
     FROM worker_projects wp JOIN accounts a ON a.id = wp.account_id JOIN projects p ON p.id = wp.project_id
     ORDER BY (wp.status = 'blocked') DESC, wp.updated_at DESC`,
  ).map((w) => ({ accountId: w.account_id, name: w.name, projectId: w.project_id, project: w.title, status: w.status, accuracy: w.accuracy, tier: w.tier, batches: w.batches, flagged: w.flagged }));
  const transfers = all<{ id: string; kind: string; name: string; title: string; amount: string; currency: Currency; status: string; attempts: number; last_error: string | null; payment_hash: string | null; created_at: number; paid_at: number | null }>(
    ctx.db,
    `SELECT t.id, t.kind, a.name, p.title, t.amount, p.currency, t.status, t.attempts, t.last_error, t.payment_hash, t.created_at, t.paid_at
     FROM transfers t JOIN accounts a ON a.id = t.account_id JOIN projects p ON p.id = t.project_id
     ORDER BY (t.status != 'paid') DESC, (t.last_error IS NOT NULL) DESC, t.created_at DESC LIMIT 200`,
  ).map((t) => ({ id: t.id, kind: t.kind, account: t.name, project: t.title, amount: BigInt(t.amount), currency: t.currency, status: t.status, attempts: t.attempts, lastError: t.last_error, paymentHash: t.payment_hash, createdAt: t.created_at, paidAt: t.paid_at }));
  const review = all<{ id: string; project_id: string; title: string; seq: number }>(
    ctx.db,
    "SELECT i.id, i.project_id, p.title, i.seq FROM items i JOIN projects p ON p.id = i.project_id WHERE i.state = 'needs_review' ORDER BY i.finalized_at DESC LIMIT 100",
  ).map((r) => ({ itemId: r.id, projectId: r.project_id, project: r.title, seq: r.seq }));
  const grants = all<{ id: string; name: string; amount: string; status: string; tx_hash: string | null; error: string | null }>(
    ctx.db,
    "SELECT g.id, a.name, g.amount, g.status, g.tx_hash, g.error FROM grants g JOIN accounts a ON a.id = g.account_id ORDER BY g.created_at DESC LIMIT 100",
  ).map((g) => ({ id: g.id, account: g.name, amount: BigInt(g.amount), status: g.status, txHash: g.tx_hash, error: g.error }));
  const events = all<AdminOverview["events"][number] & { project_id: string | null; account_id: string | null }>(
    ctx.db,
    "SELECT id, at, level, kind, project_id, account_id, ref, data FROM events ORDER BY id DESC LIMIT 150",
  ).map((e) => ({ id: e.id, at: e.at, level: e.level, kind: e.kind, projectId: e.project_id, accountId: e.account_id, ref: e.ref, data: e.data }));
  return { projects, workers, transfers, review, grants, events };
}
