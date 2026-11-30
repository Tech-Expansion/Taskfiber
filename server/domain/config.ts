/**
 * Every threshold of the verification algorithm and the business model (docs/PRD.md, "Verification algorithm" and
 * "Business model"). A project copies these settings when it is created and keeps them, so a change here never
 * changes the rules of a running project.
 */
export interface QcSettings {
  /** Gold items in the qualification test. */
  qualificationItems: number;
  /** Correct answers needed to pass it. */
  qualificationPass: number;
  /** Items per batch, gold included. */
  batchSize: number;
  /** Hidden gold items per batch. */
  batchGold: number;
  /** Rolling accuracy below this blocks the worker; a batch is paid only at or above it. */
  minAccuracy: number;
  /** Rolling accuracy at or above this is high trust; between minAccuracy and this is medium trust. */
  highTrust: number;
  /** Share of high-trust first labels sent to a second worker for audit. */
  auditRate: number;
  /** Labels an item can get at most. */
  maxLabels: number;
  /** Checks (gold answers and audit misses) that make up the rolling accuracy. */
  rollingWindow: number;
  /** Misses an audit disagreement adds to the first worker's window. */
  auditMissWeight: number;
  /** Platform fee charged to the requester on top of worker rewards, in basis points. */
  feeBps: number;
  /** Expected labels per item for the budget estimate (an estimate, shown as one). */
  expectedLabelsPerItem: number;
  /** Gold overhead for the budget estimate, as a share of the label cost. */
  goldOverhead: number;
  /** An open batch not submitted within this time expires and its items go back to the queue. */
  batchTtlMs: number;
}

export const DEFAULT_SETTINGS: QcSettings = Object.freeze({
  qualificationItems: 10,
  qualificationPass: 8,
  batchSize: 20,
  batchGold: 2,
  minAccuracy: 0.8,
  highTrust: 0.9,
  auditRate: 0.2,
  maxLabels: 3,
  rollingWindow: 20,
  auditMissWeight: 1,
  feeBps: 1_200,
  expectedLabelsPerItem: 1.4,
  goldOverhead: 0.1,
  batchTtlMs: 30 * 60_000,
});

/** The smallest number of gold items a project needs: one qualification test plus one batch. */
export const minGoldItems = (s: QcSettings): number => s.qualificationItems + s.batchGold;

/** Settings from stored JSON, with defaults for anything missing (a project created before a field existed). */
export function readSettings(json: string | null | undefined): QcSettings {
  if (!json) return { ...DEFAULT_SETTINGS };
  const parsed = JSON.parse(json) as Partial<QcSettings>;
  return { ...DEFAULT_SETTINGS, ...parsed };
}
