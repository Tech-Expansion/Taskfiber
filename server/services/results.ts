import type { AppContext } from "../context";
import { all, one } from "../db/db";
import { formatCkb } from "../domain/money";
import { budgetEstimate, escrow, fundingsOf, getProject, type ItemPayload, type Project } from "./projects";

/**
 * What the requester may see: PAY FIRST, RELEASE RESULTS AFTER (docs/PRD.md). An item is released when it is final
 * (or needs review) and every valid label behind it belongs to a batch whose payout is paid. Workers are anonymized as
 * "worker-1", "worker-2"… per project in the full export.
 */

const RELEASED = `
  i.is_gold = 0 AND i.state IN ('final', 'needs_review')
  AND EXISTS (SELECT 1 FROM labels l WHERE l.item_id = i.id AND l.valid = 1)
  AND NOT EXISTS (
    SELECT 1 FROM labels l LEFT JOIN transfers t ON t.batch_id = l.batch_id
    WHERE l.item_id = i.id AND l.valid = 1 AND (t.status IS NULL OR t.status != 'paid')
  )`;

/** Real items, released items and items that need review: what a `results.released` webhook carries. */
export function releaseCounts(ctx: AppContext, projectId: string): { items: number; released: number; needsReview: number } {
  const count = (where: string) => one<{ n: number }>(ctx.db, `SELECT COUNT(*) n FROM items i WHERE i.project_id = ? AND ${where}`, projectId)!.n;
  return { items: count("i.is_gold = 0"), released: count(RELEASED), needsReview: count("i.is_gold = 0 AND i.state = 'needs_review'") };
}

export interface ResultRow {
  itemId: string;
  seq: number;
  payload: ItemPayload;
  state: "final" | "needs_review";
  finalLabel: string | null;
  agreement: string | null;
  confidence: number | null;
  /** Majority of the optional "contains a factual error?" answers (pairwise), when any were given. */
  factualError: string | null;
  /** The requester's model's guess, in an assisted project. */
  suggestion: string | null;
  labels?: { worker: string; value: string; extra: Record<string, string> | null }[];
}

export function releasedResults(ctx: AppContext, projectId: string, opts: { full?: boolean } = {}): ResultRow[] {
  const items = all<{ id: string; seq: number; payload: string; state: "final" | "needs_review"; final_label: string | null; agreement: string | null; confidence: number | null; suggestion: string | null }>(
    ctx.db,
    `SELECT i.id, i.seq, i.payload, i.state, i.final_label, i.agreement, i.confidence, i.suggestion FROM items i WHERE i.project_id = ? AND ${RELEASED} ORDER BY i.seq`,
    projectId,
  );
  const workerNames = new Map<string, string>();
  const anon = (accountId: string) => {
    if (!workerNames.has(accountId)) workerNames.set(accountId, `worker-${workerNames.size + 1}`);
    return workerNames.get(accountId)!;
  };
  return items.map((i) => {
    const labels = all<{ account_id: string; value: string; extra: string | null }>(
      ctx.db,
      "SELECT account_id, value, extra FROM labels WHERE item_id = ? AND valid = 1 ORDER BY rowid",
      i.id,
    );
    const errors = labels.map((l) => (l.extra ? (JSON.parse(l.extra) as Record<string, string>).factualError : undefined)).filter((v): v is string => !!v);
    const yes = errors.filter((e) => e === "yes").length;
    const factualError = errors.length === 0 ? null : yes * 2 > errors.length ? "yes" : yes * 2 < errors.length ? "no" : "split";
    const row: ResultRow = {
      itemId: i.id,
      seq: i.seq,
      payload: JSON.parse(i.payload) as ItemPayload,
      state: i.state,
      finalLabel: i.state === "final" ? i.final_label : null,
      agreement: i.agreement,
      confidence: i.confidence,
      factualError,
      suggestion: i.suggestion,
    };
    if (opts.full) row.labels = labels.map((l) => ({ worker: anon(l.account_id), value: l.value, extra: l.extra ? (JSON.parse(l.extra) as Record<string, string>) : null }));
    return row;
  });
}

const csvCell = (v: unknown): string => {
  const s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * How often the released, final labels agree with the requester's model (an assisted project), or null when the project
 * has no suggestions. Tells the requester how good their model is on this data.
 */
export function modelAgreement(ctx: AppContext, projectId: string): { agreed: number; compared: number } | null {
  if (!one(ctx.db, "SELECT 1 FROM items WHERE project_id = ? AND suggestion IS NOT NULL LIMIT 1", projectId)) return null;
  const r = one<{ compared: number; agreed: number | null }>(
    ctx.db,
    `SELECT COUNT(*) compared, SUM(i.final_label = i.suggestion) agreed FROM items i WHERE i.project_id = ? AND i.state = 'final' AND ${RELEASED}`,
    projectId,
  )!;
  return { agreed: r.agreed ?? 0, compared: r.compared };
}

export function resultsCsv(project: Project, rows: readonly ResultRow[]): string {
  const payloadKeys = project.taskType === "pairwise" ? ["prompt", "responseA", "responseB"] : project.taskType === "text" ? ["text", "context"] : ["image", "caption"];
  const assisted = rows.some((r) => r.suggestion !== null);
  const header = [
    "item",
    ...payloadKeys,
    "final_label",
    "agreement",
    "confidence",
    ...(project.taskType === "pairwise" ? ["factual_error"] : []),
    ...(assisted ? ["suggestion", "agrees_with_suggestion"] : []),
    "raw_labels",
  ];
  const lines = rows.map((r) => {
    const p = r.payload as unknown as Record<string, unknown>;
    return [
      r.seq + 1,
      ...payloadKeys.map((k) => p[k] ?? ""),
      r.finalLabel ?? "",
      r.agreement ?? "",
      r.confidence ?? "",
      ...(project.taskType === "pairwise" ? [r.factualError ?? ""] : []),
      ...(assisted ? [r.suggestion ?? "", r.finalLabel === null ? "" : r.finalLabel === r.suggestion ? "yes" : "no"] : []),
      r.labels ? r.labels.map((l) => `${l.worker}:${l.value}`).join(" ") : "",
    ]
      .map(csvCell)
      .join(",");
  });
  return [header.join(","), ...lines].join("\n") + "\n";
}

/* ------------------------------------------------------------------------------------------------ Dashboard */

export interface ProjectDashboard {
  project: Project;
  counts: { items: number; gold: number; open: number; final: number; needsReview: number; released: number; labelsValid: number; labelsPaid: number };
  escrow: ReturnType<typeof escrow>;
  estimate: ReturnType<typeof budgetEstimate>;
  workers: { qualifying: number; active: number; blocked: number; failed: number };
  batches: { open: number; passed: number; failed: number; expired: number };
  fundings: ReturnType<typeof fundingsOf>;
  payouts: { paid: number; pending: number };
  /** Released final labels that agree with the requester's model (assisted projects), else null. */
  model: { agreed: number; compared: number } | null;
}

export function dashboard(ctx: AppContext, projectId: string): ProjectDashboard {
  const project = getProject(ctx, projectId);
  const count = (sql: string) => one<{ n: number }>(ctx.db, sql, projectId)!.n;
  const workers = { qualifying: 0, active: 0, blocked: 0, failed: 0 };
  for (const r of all<{ status: keyof typeof workers; n: number }>(ctx.db, "SELECT status, COUNT(*) n FROM worker_projects WHERE project_id = ? GROUP BY status", projectId)) workers[r.status] = r.n;
  const batches = { open: 0, passed: 0, failed: 0, expired: 0 };
  for (const r of all<{ status: keyof typeof batches; n: number }>(ctx.db, "SELECT status, COUNT(*) n FROM batches WHERE project_id = ? GROUP BY status", projectId)) batches[r.status] = r.n;
  return {
    project,
    counts: {
      items: count("SELECT COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 0"),
      gold: count("SELECT COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 1"),
      open: count("SELECT COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 0 AND state = 'open'"),
      final: count("SELECT COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 0 AND state = 'final'"),
      needsReview: count("SELECT COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 0 AND state = 'needs_review'"),
      released: count(`SELECT COUNT(*) n FROM items i WHERE i.project_id = ? AND ${RELEASED}`),
      labelsValid: count("SELECT COUNT(*) n FROM labels l JOIN items i ON i.id = l.item_id WHERE i.project_id = ? AND l.valid = 1"),
      labelsPaid: count("SELECT COUNT(*) n FROM labels l JOIN items i ON i.id = l.item_id JOIN transfers t ON t.batch_id = l.batch_id WHERE i.project_id = ? AND l.valid = 1 AND t.status = 'paid'"),
    },
    escrow: escrow(ctx, projectId),
    estimate: budgetEstimate(ctx, project),
    workers,
    batches,
    fundings: fundingsOf(ctx, projectId),
    payouts: {
      paid: count("SELECT COUNT(*) n FROM transfers WHERE project_id = ? AND kind = 'payout' AND status = 'paid'"),
      pending: count("SELECT COUNT(*) n FROM transfers WHERE project_id = ? AND kind = 'payout' AND status NOT IN ('paid', 'failed')"),
    },
    model: modelAgreement(ctx, projectId),
  };
}

/** Items that need the requester's decision, with their (paid) raw labels. */
export function reviewQueue(ctx: AppContext, projectId: string): ResultRow[] {
  return releasedResults(ctx, projectId, { full: true }).filter((r) => r.state === "needs_review");
}

export const ckbText = (shannons: bigint): string => `${formatCkb(shannons)} CKB`;
