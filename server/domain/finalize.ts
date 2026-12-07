import type { QcSettings } from "./config";
import { sameAnswer, type TrustTier } from "./qc";

/**
 * Label finalization per item (docs/PRD.md, step 5). An item's state is recomputed from its valid labels (labels from
 * batches that passed, oldest first) and one stored decision: whether its high-trust first label was sampled for audit.
 * The function is pure; the caller draws the audit sample once and stores it.
 */

/** A valid label as finalization sees it. */
export interface Vote {
  workerId: string;
  value: string;
  /** The worker's tier when the label's batch passed: high or medium (blocked workers' labels are never valid). */
  tier: Exclude<TrustTier, "blocked">;
  /** The worker's rolling accuracy at that moment: the trust weight of the vote. */
  weight: number;
}

export type Agreement = "1 high-trust" | "2/2" | "2/3 tiebreak" | "1 label, unconfirmed" | "needs review";

export type ItemState =
  | { status: "open"; labelsNeeded: number; slot: "first" | "second" | "audit" | "tiebreak" }
  | { status: "final"; finalLabel: string; agreement: Exclude<Agreement, "needs review">; confidence: number }
  | { status: "needs_review"; agreement: "needs review" };

export interface Decision {
  state: ItemState;
  /**
   * The audit decision for the first label, set once a high-trust first label exists: true = audited. Undefined while
   * there is no such label. The caller stores it the first time it is not undefined.
   */
  audited: boolean | undefined;
  /** A worker whose audited first label the audit label contradicts: gets an audit miss. Set only for exactly 2 votes. */
  auditMissFor: string | null;
}

/**
 * The item's state from its votes. `audited` is the stored audit decision (undefined if never drawn); `drawAudit` is
 * called only when a decision is needed and none is stored, and answers true with probability auditRate.
 */
export function decideItem(
  votes: readonly Vote[],
  audited: boolean | undefined,
  s: QcSettings,
  drawAudit: () => boolean,
): Decision {
  if (votes.length > s.maxLabels) throw new Error(`an item has at most ${s.maxLabels} labels, got ${votes.length}`);
  const first = votes[0];
  if (!first) return { state: { status: "open", labelsNeeded: 1, slot: "first" }, audited: undefined, auditMissFor: null };

  const firstIsHigh = first.tier === "high";
  const auditDecision = firstIsHigh ? (audited ?? drawAudit()) : undefined;
  const inAudit = auditDecision === true;

  if (votes.length === 1) {
    if (firstIsHigh && !inAudit) {
      return { state: final(first.value, "1 high-trust", [first], [first]), audited: auditDecision, auditMissFor: null };
    }
    const slot = inAudit ? "audit" : "second";
    return { state: { status: "open", labelsNeeded: 1, slot }, audited: auditDecision, auditMissFor: null };
  }

  const second = votes[1]!;
  const disagree = !sameAnswer(first.value, second.value);

  if (votes.length === 2) {
    // The audit miss is reported at the moment of disagreement only, so recomputing later never repeats it.
    const auditMissFor = inAudit && disagree ? first.workerId : null;
    if (!disagree) return { state: final(first.value, "2/2", votes, votes), audited: auditDecision, auditMissFor };
    if (s.maxLabels < 3) return { state: { status: "needs_review", agreement: "needs review" }, audited: auditDecision, auditMissFor };
    return { state: { status: "open", labelsNeeded: 1, slot: "tiebreak" }, audited: auditDecision, auditMissFor };
  }

  // Three labels (the first two disagreed): trust-weighted majority, unless all three differ.
  const groups = groupVotes(votes);
  if (groups.length === votes.length) return { state: { status: "needs_review", agreement: "needs review" }, audited: auditDecision, auditMissFor: null };
  const winner = groups.reduce((best, g) => (g.weight > best.weight ? g : best));
  return { state: final(winner.value, "2/3 tiebreak", winner.votes, votes), audited: auditDecision, auditMissFor: null };
}

/**
 * An item still open when its project closes will get no more labels, but its labels are paid for, so the requester
 * receives them. An open item holds one label (waiting for a second worker or an audit) or two that disagree (waiting
 * for a tiebreak). One label is delivered as it is, marked unconfirmed, with its worker's accuracy as confidence; two
 * go to the requester's review. Null when the item has no label.
 */
export function settleAtClose(votes: readonly Vote[]): Exclude<ItemState, { status: "open" }> | null {
  const first = votes[0];
  if (!first) return null;
  if (votes.length === 1) return final(first.value, "1 label, unconfirmed", votes, votes);
  return { status: "needs_review", agreement: "needs review" };
}

interface VoteGroup {
  value: string;
  votes: Vote[];
  weight: number;
}

/** Votes grouped by answer (case-insensitive), in order of first appearance; the label keeps the first spelling. */
function groupVotes(votes: readonly Vote[]): VoteGroup[] {
  const groups: VoteGroup[] = [];
  for (const vote of votes) {
    const group = groups.find((g) => sameAnswer(g.value, vote.value));
    if (group) {
      group.votes.push(vote);
      group.weight += vote.weight;
    } else groups.push({ value: vote.value, votes: [vote], weight: vote.weight });
  }
  return groups;
}

/**
 * Confidence = the trust-weighted share of the votes behind the final label × the mean accuracy of those voters.
 * One high-trust label: its worker's accuracy. 2/2: their mean accuracy. 2/3: (w1 + w2) / (w1 + w2 + w3) × mean.
 */
export function confidenceOf(winners: readonly Vote[], all: readonly Vote[]): number {
  const total = all.reduce((sum, v) => sum + v.weight, 0);
  const winning = winners.reduce((sum, v) => sum + v.weight, 0);
  if (total <= 0 || winners.length === 0) return 0;
  const meanAccuracy = winning / winners.length;
  return round4((winning / total) * meanAccuracy);
}

function final(value: string, agreement: Exclude<Agreement, "needs review">, winners: readonly Vote[], all: readonly Vote[]): Extract<ItemState, { status: "final" }> {
  return { status: "final", finalLabel: value, agreement, confidence: confidenceOf(winners, all) };
}

const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;
