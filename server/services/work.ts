import type { AppContext } from "../context";
import { all, one, run, tx } from "../db/db";
import { composeBatch, pickQualificationItems, shuffle, type Slot } from "../domain/assign";
import type { QcSettings } from "../domain/config";
import { decideItem, settleAtClose, type ItemState, type Vote } from "../domain/finalize";
import { affordableItems, feeOf, labelsCost } from "../domain/money";
import { auditMissChecks, evaluateBatch, rollingAccuracy, scoreQualification, trustTier, type BatchFailure, type TrustCheck, type TrustTier } from "../domain/qc";
import { AppError, badRequest, conflict, forbidden, logEvent, newId, notFound } from "../util";
import { assertActiveForWork, escrow, getProject, ledgerWrite, type ItemPayload, type Project } from "./projects";

/**
 * The worker's side of the verification algorithm (docs/PRD.md): qualification, batches with hidden gold, batch
 * evaluation, labels, item finalization and trust. Every write happens in one SQLite transaction per request.
 */

export type WorkerStatus = "none" | "qualifying" | "failed" | "active" | "blocked";

export interface WorkerStanding {
  status: WorkerStatus;
  accuracy: number | null;
  tier: TrustTier | null;
}

export function standing(ctx: AppContext, accountId: string, projectId: string): WorkerStanding {
  const row = one<{ status: WorkerStatus; accuracy: number | null; tier: TrustTier | null }>(
    ctx.db,
    "SELECT status, accuracy, tier FROM worker_projects WHERE account_id = ? AND project_id = ?",
    accountId,
    projectId,
  );
  return row ?? { status: "none", accuracy: null, tier: null };
}

function checksOf(ctx: AppContext, accountId: string, projectId: string): TrustCheck[] {
  return all<{ correct: number }>(ctx.db, "SELECT correct FROM trust_events WHERE account_id = ? AND project_id = ? ORDER BY id", accountId, projectId).map(
    (r) => ({ correct: r.correct === 1 }),
  );
}

function addChecks(ctx: AppContext, accountId: string, projectId: string, kind: "qualification" | "gold" | "audit_miss", checks: TrustCheck[], ref: string): void {
  const insert = ctx.db.prepare("INSERT INTO trust_events (account_id, project_id, kind, correct, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)");
  for (const c of checks) insert.run(accountId, projectId, kind, c.correct ? 1 : 0, ref, ctx.now());
}

export interface ShownItem {
  id: string;
  payload: ItemPayload;
  /** The model's guess, in an assisted project (check items: the server's, half of them wrong). */
  suggestion?: string;
}

const shown = (rows: { id: string; payload: string; suggestion: string | null }[]): ShownItem[] =>
  rows.map((r) => ({ id: r.id, payload: JSON.parse(r.payload) as ItemPayload, ...(r.suggestion ? { suggestion: r.suggestion } : {}) }));

/* ------------------------------------------------------------------------------------------------ Qualification */

export interface QualificationView {
  id: string;
  items: ShownItem[];
  submitted: boolean;
  result: { passed: boolean; correct: number; total: number } | null;
}

function noSelfWork(project: Project, accountId: string): void {
  if (project.requesterId === accountId) throw forbidden("You cannot work on your own project.");
}

/** Starts (or returns) the worker's qualification test: qualificationItems gold items they have never seen. */
export function startQualification(ctx: AppContext, accountId: string, projectId: string, opts: { acceptSensitive?: boolean } = {}): QualificationView {
  const project = getProject(ctx, projectId);
  noSelfWork(project, accountId);
  const existing = qualificationOf(ctx, accountId, projectId);
  if (existing) return existing;
  assertActiveForWork(project, ctx.now());
  // The requester marked the content sensitive (domain/details.ts): the worker confirms before seeing any of it.
  if (project.details.sensitive && !opts.acceptSensitive) {
    throw conflict("sensitive_consent", "This project may contain sensitive content. Confirm that you want to see it before the test starts.");
  }
  return tx(ctx.db, () => {
    const unseen = all<{ id: string; wrong_guess: number }>(
      ctx.db,
      "SELECT id, (suggestion IS NOT NULL AND suggestion != gold_answer) wrong_guess FROM items i WHERE project_id = ? AND is_gold = 1 AND NOT EXISTS (SELECT 1 FROM exposures e WHERE e.account_id = ? AND e.item_id = i.id) ORDER BY seq",
      projectId,
      accountId,
    );
    const ids = pickBalanced(unseen, project.settings, ctx.random);
    if (!ids) throw conflict("no_gold", "This project does not have enough gold items for a qualification test.");
    const id = newId("qal");
    const now = ctx.now();
    run(ctx.db, "INSERT INTO qualifications (id, account_id, project_id, item_ids, started_at) VALUES (?, ?, ?, ?, ?)", id, accountId, projectId, JSON.stringify(ids), now);
    const expose = ctx.db.prepare("INSERT OR IGNORE INTO exposures (account_id, item_id, project_id, at) VALUES (?, ?, ?, ?)");
    for (const itemId of ids) expose.run(accountId, itemId, projectId, now);
    run(
      ctx.db,
      "INSERT INTO worker_projects (account_id, project_id, status, joined_at, updated_at) VALUES (?, ?, 'qualifying', ?, ?) ON CONFLICT DO NOTHING",
      accountId,
      projectId,
      now,
      now,
    );
    logEvent(ctx, "info", "qualification.started", { projectId, accountId, ref: id });
    return qualificationOf(ctx, accountId, projectId)!;
  });
}

/**
 * The test's items. In an assisted project half of them carry a wrong guess (as many as there are), so a worker who
 * accepts every guess cannot pass; otherwise any unseen check items.
 */
function pickBalanced(unseen: readonly { id: string; wrong_guess: number }[], s: QcSettings, random: () => number): string[] | null {
  const wrong = unseen.filter((u) => u.wrong_guess === 1).map((u) => u.id);
  if (wrong.length === 0) return pickQualificationItems(unseen.map((u) => u.id), s, random);
  if (unseen.length < s.qualificationItems) return null;
  const right = unseen.filter((u) => u.wrong_guess !== 1).map((u) => u.id);
  const fromWrong = shuffle([...wrong], random).slice(0, Math.ceil(s.qualificationItems / 2));
  const fromRight = shuffle([...right], random).slice(0, s.qualificationItems - fromWrong.length);
  const rest = shuffle(unseen.map((u) => u.id).filter((id) => !fromWrong.includes(id) && !fromRight.includes(id)), random);
  return shuffle([...fromWrong, ...fromRight, ...rest].slice(0, s.qualificationItems), random);
}

export function qualificationOf(ctx: AppContext, accountId: string, projectId: string): QualificationView | null {
  const q = one<{ id: string; item_ids: string; submitted_at: number | null; passed: number | null; correct: number | null }>(
    ctx.db,
    "SELECT * FROM qualifications WHERE account_id = ? AND project_id = ?",
    accountId,
    projectId,
  );
  if (!q) return null;
  const ids = JSON.parse(q.item_ids) as string[];
  const rows = all<{ id: string; payload: string; suggestion: string | null }>(ctx.db, `SELECT id, payload, suggestion FROM items WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    id: q.id,
    items: shown(ids.map((id) => byId.get(id)!)),
    submitted: q.submitted_at !== null,
    result: q.submitted_at === null ? null : { passed: q.passed === 1, correct: q.correct ?? 0, total: ids.length },
  };
}

export interface QualificationResult {
  passed: boolean;
  correct: number;
  total: number;
  accuracy: number;
  tier: TrustTier | null;
}

export function submitQualification(ctx: AppContext, accountId: string, projectId: string, answers: Record<string, string>): QualificationResult {
  const project = getProject(ctx, projectId);
  return tx(ctx.db, () => {
    const q = one<{ id: string; item_ids: string; submitted_at: number | null }>(ctx.db, "SELECT * FROM qualifications WHERE account_id = ? AND project_id = ?", accountId, projectId);
    if (!q) throw notFound("Qualification test");
    if (q.submitted_at !== null) throw conflict("already_submitted", "You already took this qualification test.");
    const ids = JSON.parse(q.item_ids) as string[];
    const gold = new Map(
      all<{ id: string; gold_answer: string }>(ctx.db, `SELECT id, gold_answer FROM items WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids).map((r) => [r.id, r.gold_answer]),
    );
    const scored = ids.map((id) => {
      const answer = answers[id];
      if (typeof answer !== "string" || !answer.trim()) throw badRequest("Answer every question of the test.");
      return { answer, goldAnswer: gold.get(id)! };
    });
    const r = scoreQualification(scored, project.settings);
    const accuracy = r.correct / r.total;
    const tier = r.passed ? trustTier(accuracy, project.settings) : null;
    run(ctx.db, "UPDATE qualifications SET answers = ?, correct = ?, passed = ?, submitted_at = ? WHERE id = ?", JSON.stringify(answers), r.correct, r.passed ? 1 : 0, ctx.now(), q.id);
    addChecks(ctx, accountId, projectId, "qualification", r.checks, q.id);
    run(
      ctx.db,
      "UPDATE worker_projects SET status = ?, accuracy = ?, tier = ?, updated_at = ? WHERE account_id = ? AND project_id = ?",
      r.passed ? "active" : "failed",
      accuracy,
      tier,
      ctx.now(),
      accountId,
      projectId,
    );
    logEvent(ctx, "info", r.passed ? "qualification.passed" : "qualification.failed", { projectId, accountId, ref: q.id, data: { correct: r.correct, total: r.total } });
    return { passed: r.passed, correct: r.correct, total: r.total, accuracy, tier };
  });
}

/* ------------------------------------------------------------------------------------------------ Batches */

export interface BatchView {
  id: string;
  projectId: string;
  status: "open" | "passed" | "failed" | "expired";
  expiresAt: number;
  items: ShownItem[];
}

function requireActiveWorker(ctx: AppContext, accountId: string, projectId: string): WorkerStanding {
  const s = standing(ctx, accountId, projectId);
  if (s.status === "blocked") throw new AppError(403, "blocked", "You are blocked on this project: your accuracy on hidden check items fell below the minimum.");
  if (s.status !== "active") throw new AppError(403, "not_qualified", "Pass the qualification test first.");
  return s;
}

const BATCH_REFUSAL: Record<"no_items" | "no_gold" | "budget", string> = {
  no_items: "There are no items left for you on this project right now.",
  no_gold: "You have seen every check item of this project, so it cannot give you more batches.",
  budget: "The project's budget is used up. The requester can top it up.",
};

/** The worker's open batch, or a new one: 18 real items they have never seen plus 2 hidden gold, budget reserved. */
export function requestBatch(ctx: AppContext, accountId: string, projectId: string): BatchView {
  const project = getProject(ctx, projectId);
  noSelfWork(project, accountId);
  assertActiveForWork(project, ctx.now());
  requireActiveWorker(ctx, accountId, projectId);
  return tx(ctx.db, () => {
    const open = one<{ id: string; expires_at: number }>(ctx.db, "SELECT id, expires_at FROM batches WHERE project_id = ? AND account_id = ? AND status = 'open'", projectId, accountId);
    if (open && open.expires_at > ctx.now()) return batchView(ctx, open.id);
    if (open) expireBatch(ctx, open.id);
    // The requester's cap on batches per worker (domain/details.ts): submitted batches count, expired ones do not.
    const cap = project.details.maxBatchesPerWorker;
    if (cap !== null) {
      const done = one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM batches WHERE project_id = ? AND account_id = ? AND status NOT IN ('open', 'expired')", projectId, accountId)!.n;
      if (done >= cap) throw conflict("batch_limit", `This project allows ${cap === 1 ? "1 batch" : `${cap} batches`} per worker, and you have done ${done === 1 ? "it" : "them"}. Thank you!`);
    }

    const real = all<{ id: string; next_slot: Slot; seq: number }>(
      ctx.db,
      `SELECT i.id, i.next_slot, i.seq FROM items i
       WHERE i.project_id = ? AND i.is_gold = 0 AND i.state = 'open'
         AND NOT EXISTS (SELECT 1 FROM exposures e WHERE e.account_id = ? AND e.item_id = i.id)
         AND i.labels_needed > (SELECT COUNT(*) FROM batch_items bi JOIN batches b ON b.id = bi.batch_id WHERE bi.item_id = i.id AND b.status = 'open')`,
      projectId,
      accountId,
    ).map((r) => ({ itemId: r.id, slot: r.next_slot, order: r.seq }));
    const gold = all<{ id: string }>(
      ctx.db,
      "SELECT id FROM items i WHERE project_id = ? AND is_gold = 1 AND NOT EXISTS (SELECT 1 FROM exposures e WHERE e.account_id = ? AND e.item_id = i.id)",
      projectId,
      accountId,
    ).map((r) => r.id);
    const available = escrow(ctx, projectId).available;
    const plan = composeBatch({
      real,
      gold,
      affordableItems: affordableItems(available, project.price, project.settings.feeBps),
      s: project.settings,
      random: ctx.random,
    });
    if (!plan.ok) throw conflict(plan.reason, BATCH_REFUSAL[plan.reason]);

    const id = newId("bat");
    const now = ctx.now();
    const reserved = labelsCost(plan.entries.length, project.price, project.settings.feeBps).total;
    run(
      ctx.db,
      "INSERT INTO batches (id, project_id, account_id, status, reserved, issued_at, expires_at) VALUES (?, ?, ?, 'open', ?, ?, ?)",
      id,
      projectId,
      accountId,
      reserved.toString(),
      now,
      now + project.settings.batchTtlMs,
    );
    const addItem = ctx.db.prepare("INSERT INTO batch_items (batch_id, item_id, position, is_gold, slot) VALUES (?, ?, ?, ?, ?)");
    const expose = ctx.db.prepare("INSERT OR IGNORE INTO exposures (account_id, item_id, project_id, at) VALUES (?, ?, ?, ?)");
    plan.entries.forEach((e, position) => {
      addItem.run(id, e.itemId, position, e.isGold ? 1 : 0, e.slot);
      expose.run(accountId, e.itemId, projectId, now);
    });
    ledgerWrite(ctx, projectId, "reserve", -reserved, id);
    logEvent(ctx, "info", "batch.issued", { projectId, accountId, ref: id, data: { real: plan.realCount, gold: plan.goldCount, reserved } });
    return batchView(ctx, id);
  });
}

export function batchView(ctx: AppContext, batchId: string): BatchView {
  const b = one<{ id: string; project_id: string; status: BatchView["status"]; expires_at: number }>(ctx.db, "SELECT * FROM batches WHERE id = ?", batchId);
  if (!b) throw notFound("Batch");
  const rows = all<{ id: string; payload: string; suggestion: string | null }>(
    ctx.db,
    "SELECT i.id, i.payload, i.suggestion FROM batch_items bi JOIN items i ON i.id = bi.item_id WHERE bi.batch_id = ? ORDER BY bi.position",
    batchId,
  );
  return { id: b.id, projectId: b.project_id, status: b.status, expiresAt: b.expires_at, items: shown(rows) };
}

/** Expires an open batch: its reservation goes back to the escrow and its items back to the queue (never to this worker). */
export function expireBatch(ctx: AppContext, batchId: string): boolean {
  return tx(ctx.db, () => {
    const b = one<{ project_id: string; account_id: string; reserved: string; status: string }>(ctx.db, "SELECT * FROM batches WHERE id = ?", batchId);
    if (!b || b.status !== "open") return false;
    run(ctx.db, "UPDATE batches SET status = 'expired' WHERE id = ?", batchId);
    ledgerWrite(ctx, b.project_id, "release", BigInt(b.reserved), batchId);
    logEvent(ctx, "info", "batch.expired", { projectId: b.project_id, accountId: b.account_id, ref: batchId });
    return true;
  });
}

export interface AnswerInput {
  itemId: string;
  value: string;
  /** Optional extra answers: for pairwise, { factualError: "yes" | "no" }. */
  extra?: Record<string, string> | null;
  /** Time spent on the item, for the too-fast signal. */
  ms?: number | null;
}

export interface BatchResult {
  batchId: string;
  status: "passed" | "failed";
  failure: BatchFailure | null;
  goldCorrect: number;
  goldTotal: number;
  accuracy: number;
  tier: TrustTier;
  blocked: boolean;
  payout: { id: string; amount: bigint } | null;
  flags: string[];
}

/** Below this median time per item, a batch is flagged as too fast (a signal for the admin, not a rule). */
export const TOO_FAST_MEDIAN_MS = 1_500;
/** One answer for more than this share of a batch's items is flagged as a repeated pattern (batches of 15+ items). */
export const REPEATED_SHARE = 0.9;
const REPEATED_MIN_ITEMS = 15;

export function antiFraudFlags(answers: readonly AnswerInput[]): string[] {
  const flags: string[] = [];
  const times = answers.map((a) => a.ms).filter((m): m is number => typeof m === "number" && m >= 0).sort((a, b) => a - b);
  if (times.length >= 5 && times[Math.floor(times.length / 2)]! < TOO_FAST_MEDIAN_MS) flags.push("too_fast");
  if (answers.length >= REPEATED_MIN_ITEMS) {
    const counts = new Map<string, number>();
    for (const a of answers) counts.set(a.value.toLowerCase(), (counts.get(a.value.toLowerCase()) ?? 0) + 1);
    if (Math.max(...counts.values()) / answers.length > REPEATED_SHARE) flags.push("repeated");
  }
  return flags;
}

/**
 * Batch payout rule (PRD step 3). A batch is answered once: a second submit is refused. Passed: every label becomes
 * valid, a payout for every item (gold included) waits for the worker's invoice, and the real items move on. Failed:
 * the labels are kept for the record but never count, and the reservation goes back to the escrow.
 */
export function submitBatch(ctx: AppContext, accountId: string, batchId: string, answers: readonly AnswerInput[]): BatchResult {
  return tx(ctx.db, () => {
    const b = one<{ id: string; project_id: string; account_id: string; status: string; reserved: string; expires_at: number }>(ctx.db, "SELECT * FROM batches WHERE id = ?", batchId);
    if (!b) throw notFound("Batch");
    if (b.account_id !== accountId) throw forbidden("This is not your batch.");
    if (b.status === "passed" || b.status === "failed") throw conflict("already_submitted", "This batch was already submitted.");
    if (b.status === "expired") throw conflict("expired", "This batch expired. Ask for a new one.");
    if (b.expires_at < ctx.now()) {
      expireBatch(ctx, batchId);
      throw conflict("expired", "This batch expired. Ask for a new one.");
    }
    const project = getProject(ctx, b.project_id);
    const entries = all<{ item_id: string; is_gold: number; gold_answer: string | null }>(
      ctx.db,
      "SELECT bi.item_id, bi.is_gold, i.gold_answer FROM batch_items bi JOIN items i ON i.id = bi.item_id WHERE bi.batch_id = ? ORDER BY bi.position",
      batchId,
    );
    const byItem = new Map(answers.map((a) => [a.itemId, a]));
    if (byItem.size !== answers.length || answers.length !== entries.length || entries.some((e) => !byItem.has(e.item_id))) {
      throw badRequest("Answer every item of the batch, once each.");
    }
    for (const a of answers) {
      if (!project.labelSet.some((l) => l.toLowerCase() === a.value.trim().toLowerCase())) throw badRequest(`"${a.value}" is not one of the labels.`);
    }

    const goldAnswers = entries.filter((e) => e.is_gold === 1).map((e) => ({ answer: byItem.get(e.item_id)!.value, goldAnswer: e.gold_answer! }));
    const ev = evaluateBatch(goldAnswers, checksOf(ctx, accountId, b.project_id), project.settings);
    addChecks(ctx, accountId, b.project_id, "gold", ev.newChecks, batchId);
    const flags = antiFraudFlags(answers);
    const now = ctx.now();
    run(
      ctx.db,
      "UPDATE batches SET status = ?, submitted_at = ?, failure = ?, gold_correct = ?, gold_total = ?, accuracy = ?, tier = ?, flags = ? WHERE id = ?",
      ev.passed ? "passed" : "failed",
      now,
      ev.failure,
      ev.goldCorrect,
      ev.goldTotal,
      ev.accuracy,
      ev.tier,
      JSON.stringify(flags),
      batchId,
    );
    run(
      ctx.db,
      "UPDATE worker_projects SET status = ?, accuracy = ?, tier = ?, updated_at = ? WHERE account_id = ? AND project_id = ?",
      ev.block ? "blocked" : "active",
      ev.accuracy,
      ev.tier,
      now,
      accountId,
      b.project_id,
    );
    const label = ctx.db.prepare("INSERT INTO labels (id, item_id, batch_id, account_id, value, extra, ms_spent, valid, tier, weight, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const e of entries) {
      const a = byItem.get(e.item_id)!;
      const value = project.labelSet.find((l) => l.toLowerCase() === a.value.trim().toLowerCase())!;
      label.run(newId("lbl"), e.item_id, batchId, accountId, value, a.extra ? JSON.stringify(a.extra) : null, a.ms ?? null, ev.passed ? 1 : 0, ev.tier, ev.accuracy, now);
    }

    let payout: BatchResult["payout"] = null;
    if (ev.passed) {
      const reward = BigInt(entries.length) * project.price;
      const fee = feeOf(reward, project.settings.feeBps);
      const transferId = newId("pay");
      run(
        ctx.db,
        "INSERT INTO transfers (id, kind, project_id, account_id, batch_id, amount, fee, status, created_at, updated_at) VALUES (?, 'payout', ?, ?, ?, ?, ?, 'awaiting_invoice', ?, ?)",
        transferId,
        b.project_id,
        accountId,
        batchId,
        reward.toString(),
        fee.toString(),
        now,
        now,
      );
      payout = { id: transferId, amount: reward };
      // The worker's node is asked for an invoice (payout.invoice_requested, for a worker's or AI agent's webhook).
      logEvent(ctx, "info", "payout.created", { projectId: b.project_id, accountId, ref: transferId, data: { amount: reward, batchId } });
      for (const e of entries) if (e.is_gold === 0) applyFinalization(ctx, project, e.item_id);
    } else {
      ledgerWrite(ctx, b.project_id, "release", BigInt(b.reserved), batchId);
    }
    logEvent(ctx, ev.block ? "warn" : "info", ev.passed ? "batch.passed" : "batch.failed", {
      projectId: b.project_id,
      accountId,
      ref: batchId,
      data: { failure: ev.failure, goldCorrect: ev.goldCorrect, accuracy: ev.accuracy, tier: ev.tier, blocked: ev.block, flags },
    });
    if (ev.block) logEvent(ctx, "warn", "worker.blocked", { projectId: b.project_id, accountId, ref: batchId, data: { accuracy: ev.accuracy } });
    return {
      batchId,
      status: ev.passed ? "passed" : "failed",
      failure: ev.failure,
      goldCorrect: ev.goldCorrect,
      goldTotal: ev.goldTotal,
      accuracy: ev.accuracy,
      tier: ev.tier,
      blocked: ev.block,
      payout,
      flags,
    };
  });
}

/** Recomputes an item from its valid labels (finalize.ts) and stores the result; applies an audit miss once. */
export function applyFinalization(ctx: AppContext, project: Project, itemId: string): void {
  const item = one<{ audited: number | null }>(ctx.db, "SELECT audited FROM items WHERE id = ?", itemId);
  if (!item) throw notFound("Item");
  const stored = item.audited === null ? undefined : item.audited === 1;
  const d = decideItem(votesOf(ctx, itemId), stored, project.settings, () => ctx.random() < project.settings.auditRate);
  storeItemState(ctx, project.id, itemId, d.state, d.audited === undefined ? null : d.audited ? 1 : 0);
  if (d.auditMissFor) applyAuditMiss(ctx, project, d.auditMissFor, itemId);
}

/**
 * A closing project with no open batch gets no more labels, so each real item still waiting for a worker is settled
 * from the labels it has (finalize.ts, settleAtClose): the requester receives every label they paid for. Returns how
 * many items were settled; running it again settles none.
 */
export function settleWaitingItems(ctx: AppContext, projectId: string): number {
  const waiting = all<{ id: string; audited: number | null }>(
    ctx.db,
    "SELECT i.id, i.audited FROM items i WHERE i.project_id = ? AND i.is_gold = 0 AND i.state = 'open' AND EXISTS (SELECT 1 FROM labels l WHERE l.item_id = i.id AND l.valid = 1)",
    projectId,
  );
  for (const item of waiting) {
    const state = settleAtClose(votesOf(ctx, item.id));
    if (state) storeItemState(ctx, projectId, item.id, state, item.audited);
  }
  if (waiting.length > 0) logEvent(ctx, "info", "items.settled", { projectId, data: { settled: waiting.length } });
  return waiting.length;
}

/** The item's valid labels (from batches that passed), oldest first, as finalization sees them. */
function votesOf(ctx: AppContext, itemId: string): Vote[] {
  return all<{ account_id: string; value: string; tier: TrustTier; weight: number }>(
    ctx.db,
    "SELECT account_id, value, tier, weight FROM labels WHERE item_id = ? AND valid = 1 ORDER BY rowid",
    itemId,
  ).map<Vote>((v) => ({ workerId: v.account_id, value: v.value, tier: v.tier === "high" ? "high" : "medium", weight: v.weight }));
}

function storeItemState(ctx: AppContext, projectId: string, itemId: string, s: ItemState, audited: number | null): void {
  if (s.status === "open") {
    run(ctx.db, "UPDATE items SET state = 'open', next_slot = ?, labels_needed = ?, audited = ? WHERE id = ?", s.slot, s.labelsNeeded, audited, itemId);
  } else if (s.status === "final") {
    run(
      ctx.db,
      "UPDATE items SET state = 'final', next_slot = NULL, labels_needed = 0, audited = ?, final_label = ?, agreement = ?, confidence = ?, finalized_at = ? WHERE id = ?",
      audited,
      s.finalLabel,
      s.agreement,
      s.confidence,
      ctx.now(),
      itemId,
    );
  } else {
    run(ctx.db, "UPDATE items SET state = 'needs_review', next_slot = NULL, labels_needed = 0, audited = ?, agreement = 'needs review', finalized_at = ? WHERE id = ?", audited, ctx.now(), itemId);
    logEvent(ctx, "info", "item.needs_review", { projectId, ref: itemId });
  }
}

/** An audit disagreement lowers the first worker's trust (PRD step 5) and can block them. */
function applyAuditMiss(ctx: AppContext, project: Project, accountId: string, itemId: string): void {
  addChecks(ctx, accountId, project.id, "audit_miss", auditMissChecks(project.settings), itemId);
  const accuracy = rollingAccuracy(checksOf(ctx, accountId, project.id), project.settings.rollingWindow) ?? 0;
  const tier = trustTier(accuracy, project.settings);
  const current = standing(ctx, accountId, project.id);
  const status = tier === "blocked" ? "blocked" : current.status;
  run(ctx.db, "UPDATE worker_projects SET status = ?, accuracy = ?, tier = ?, updated_at = ? WHERE account_id = ? AND project_id = ?", status, accuracy, tier, ctx.now(), accountId, project.id);
  logEvent(ctx, "warn", "worker.audit_miss", { projectId: project.id, accountId, ref: itemId, data: { accuracy, tier } });
  if (tier === "blocked" && current.status !== "blocked") logEvent(ctx, "warn", "worker.blocked", { projectId: project.id, accountId, ref: itemId, data: { accuracy, reason: "audit" } });
}
