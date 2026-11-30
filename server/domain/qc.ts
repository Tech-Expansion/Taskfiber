import type { QcSettings } from "./config";

/** One check in a worker's rolling window: a gold answer (qualification or batch) or an audit miss. */
export interface TrustCheck {
  correct: boolean;
}

export type TrustTier = "high" | "medium" | "blocked";

export interface QualificationResult {
  correct: number;
  total: number;
  passed: boolean;
  /** The checks the answers add to the worker's window, in answer order. */
  checks: TrustCheck[];
}

/** Scores a qualification test: each answer against its gold answer; passed at qualificationPass correct or more. */
export function scoreQualification(
  answers: readonly { answer: string; goldAnswer: string }[],
  s: QcSettings,
): QualificationResult {
  if (answers.length !== s.qualificationItems) {
    throw new Error(`a qualification needs ${s.qualificationItems} answers, got ${answers.length}`);
  }
  const checks = answers.map((a) => ({ correct: sameAnswer(a.answer, a.goldAnswer) }));
  const correct = checks.filter((c) => c.correct).length;
  return { correct, total: answers.length, passed: correct >= s.qualificationPass, checks };
}

/** Answers compare case-insensitively and without surrounding spaces: "A", "a" and " a " are the same label. */
export const sameAnswer = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Share of correct checks among the last `window` checks (oldest first in `checks`); null with no checks yet. */
export function rollingAccuracy(checks: readonly TrustCheck[], window: number): number | null {
  const recent = checks.slice(-window);
  if (recent.length === 0) return null;
  return recent.filter((c) => c.correct).length / recent.length;
}

/** The tier for an accuracy: high at highTrust or more, medium at minAccuracy or more, blocked below. */
export function trustTier(accuracy: number, s: QcSettings): TrustTier {
  if (accuracy >= s.highTrust) return "high";
  if (accuracy >= s.minAccuracy) return "medium";
  return "blocked";
}

export type BatchFailure = "gold_miss" | "low_accuracy";

export interface BatchEvaluation {
  /** True when both gold items are correct and the rolling accuracy, updated with them, is at least minAccuracy. */
  passed: boolean;
  /** Why the batch is not paid; null when it passed. Low accuracy wins over a gold miss, since it also blocks. */
  failure: BatchFailure | null;
  /** The worker is blocked from now on (rolling accuracy below minAccuracy). */
  block: boolean;
  goldCorrect: number;
  goldTotal: number;
  /** Rolling accuracy after adding this batch's gold answers. */
  accuracy: number;
  tier: TrustTier;
  /** The checks this batch adds to the worker's window. */
  newChecks: TrustCheck[];
}

/**
 * Batch payout rule (PRD step 3): check the batch's gold items, update the rolling accuracy, and pay only when every
 * gold answer is correct and the accuracy is at least minAccuracy. Below minAccuracy the worker is blocked.
 */
export function evaluateBatch(
  goldAnswers: readonly { answer: string; goldAnswer: string }[],
  priorChecks: readonly TrustCheck[],
  s: QcSettings,
): BatchEvaluation {
  if (goldAnswers.length === 0) throw new Error("a batch needs at least one gold item");
  const newChecks = goldAnswers.map((g) => ({ correct: sameAnswer(g.answer, g.goldAnswer) }));
  const goldCorrect = newChecks.filter((c) => c.correct).length;
  const accuracy = rollingAccuracy([...priorChecks, ...newChecks], s.rollingWindow) ?? 0;
  const tier = trustTier(accuracy, s);
  const block = tier === "blocked";
  const allGold = goldCorrect === goldAnswers.length;
  const failure: BatchFailure | null = block ? "low_accuracy" : allGold ? null : "gold_miss";
  return { passed: failure === null, failure, block, goldCorrect, goldTotal: goldAnswers.length, accuracy, tier, newChecks };
}

/** The checks an audit disagreement adds to the first worker's window: auditMissWeight misses. */
export const auditMissChecks = (s: QcSettings): TrustCheck[] =>
  Array.from({ length: s.auditMissWeight }, () => ({ correct: false }));
