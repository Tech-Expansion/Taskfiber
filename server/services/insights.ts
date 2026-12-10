import { createHash } from "node:crypto";
import type { AppContext } from "../context";
import { all } from "../db/db";

/**
 * What a requester sees about the people and the pace behind a project (the project page's Workers tab and its
 * "finishes in" estimate), like Labelbox's and Label Studio's per-member performance tables. Read-only; no worker's
 * account id leaves the server.
 */

export type WorkerState = "qualifying" | "failed" | "active" | "blocked";

export interface ProjectWorker {
  /** A stable code for this worker on this project only ("W-3F2A"): the same person gets another code on another project. */
  code: string;
  status: WorkerState;
  tier: "high" | "medium" | "blocked" | null;
  /** Rolling accuracy on hidden check items, 0–1. */
  accuracy: number | null;
  qualification: { correct: number | null; total: number };
  batches: { passed: number; failed: number; open: number };
  /** Valid labels this worker gave on real items (check items left out, as in the throughput). */
  labels: number;
  /** Shannons paid to this worker for this project, as a decimal string. */
  paid: string;
  lastActiveAt: number;
}

/** One paid batch: when its payout was paid, and how many real items it labelled. */
export interface ThroughputPoint {
  at: number;
  labels: number;
}

const workerCode = (projectId: string, accountId: string): string =>
  `W-${createHash("sha256").update(`${projectId}:${accountId}`).digest("hex").slice(0, 4).toUpperCase()}`;

export function projectWorkers(ctx: AppContext, projectId: string): ProjectWorker[] {
  const rows = all<{ account_id: string; status: WorkerState; accuracy: number | null; tier: ProjectWorker["tier"]; updated_at: number }>(
    ctx.db,
    "SELECT account_id, status, accuracy, tier, updated_at FROM worker_projects WHERE project_id = ?",
    projectId,
  );
  const quals = new Map(
    all<{ account_id: string; correct: number | null; item_ids: string }>(ctx.db, "SELECT account_id, correct, item_ids FROM qualifications WHERE project_id = ?", projectId).map(
      (q) => [q.account_id, { correct: q.correct, total: (JSON.parse(q.item_ids) as unknown[]).length }],
    ),
  );
  const batches = new Map<string, ProjectWorker["batches"]>();
  const lastBatch = new Map<string, number>();
  for (const b of all<{ account_id: string; status: string; n: number; last: number | null }>(
    ctx.db,
    "SELECT account_id, status, COUNT(*) n, MAX(COALESCE(submitted_at, issued_at)) last FROM batches WHERE project_id = ? GROUP BY account_id, status",
    projectId,
  )) {
    const c = batches.get(b.account_id) ?? { passed: 0, failed: 0, open: 0 };
    if (b.status === "passed" || b.status === "failed" || b.status === "open") c[b.status] = b.n;
    batches.set(b.account_id, c);
    lastBatch.set(b.account_id, Math.max(lastBatch.get(b.account_id) ?? 0, b.last ?? 0));
  }
  const labels = new Map(
    all<{ account_id: string; n: number }>(
      ctx.db,
      "SELECT l.account_id, COUNT(*) n FROM labels l JOIN items i ON i.id = l.item_id WHERE i.project_id = ? AND i.is_gold = 0 AND l.valid = 1 GROUP BY l.account_id",
      projectId,
    ).map((r) => [r.account_id, r.n]),
  );
  const paid = new Map<string, bigint>();
  for (const t of all<{ account_id: string; amount: string }>(ctx.db, "SELECT account_id, amount FROM transfers WHERE project_id = ? AND kind = 'payout' AND status = 'paid'", projectId)) {
    paid.set(t.account_id, (paid.get(t.account_id) ?? 0n) + BigInt(t.amount));
  }
  const order: Record<WorkerState, number> = { active: 0, qualifying: 1, blocked: 2, failed: 3 };
  return rows
    .map((r) => ({
      code: workerCode(projectId, r.account_id),
      status: r.status,
      tier: r.tier,
      accuracy: r.accuracy,
      qualification: quals.get(r.account_id) ?? { correct: null, total: 0 },
      batches: batches.get(r.account_id) ?? { passed: 0, failed: 0, open: 0 },
      labels: labels.get(r.account_id) ?? 0,
      paid: String(paid.get(r.account_id) ?? 0n),
      lastActiveAt: Math.max(r.updated_at, lastBatch.get(r.account_id) ?? 0),
    }))
    .sort((a, b) => order[a.status] - order[b.status] || b.labels - a.labels || b.lastActiveAt - a.lastActiveAt);
}

export function projectThroughput(ctx: AppContext, projectId: string): ThroughputPoint[] {
  return all<{ at: number; labels: number }>(
    ctx.db,
    `SELECT t.paid_at AS at, (SELECT COUNT(*) FROM batch_items bi WHERE bi.batch_id = t.batch_id AND bi.is_gold = 0) AS labels
     FROM transfers t WHERE t.project_id = ? AND t.kind = 'payout' AND t.status = 'paid' AND t.paid_at IS NOT NULL ORDER BY t.paid_at`,
    projectId,
  );
}
