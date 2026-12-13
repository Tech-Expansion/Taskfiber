import type { QcSettings } from "./config";

/**
 * Amounts are CKB shannons (1 CKB = 10^8 shannons) as bigint. The budget estimate and the escrow arithmetic of
 * docs/PRD.md ("Business model") and docs/ARCHITECTURE.md ("Escrow rules").
 */

export const SHANNONS_PER_CKB = 100_000_000n;
const BPS = 10_000n;

export const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;

/** The platform fee on `amount`, rounded up to the shannon. */
export const feeOf = (amount: bigint, feeBps: number): bigint => ceilDiv(amount * BigInt(feeBps), BPS);

/** What paying `labels` labels at `price` costs the requester: the reward plus the fee on it. */
export function labelsCost(labels: number, price: bigint, feeBps: number): { reward: bigint; fee: bigint; total: bigint } {
  const reward = BigInt(labels) * price;
  const fee = feeOf(reward, feeBps);
  return { reward, fee, total: reward + fee };
}

export interface BudgetEstimate {
  /** items × expected labels per item, rounded up. An estimate. */
  expectedLabels: number;
  labels: bigint;
  goldOverhead: bigint;
  rewards: bigint;
  fee: bigint;
  total: bigint;
}

/** items × expectedLabelsPerItem × price + goldOverhead + feeBps on both (PRD, "Business model"). */
export function estimateBudget(itemCount: number, price: bigint, s: QcSettings): BudgetEstimate {
  // Rounded to 6 decimals first, so 100 × 1.4 is 140 and not 140.00000000000003.
  const expectedLabels = Math.ceil(Math.round(itemCount * s.expectedLabelsPerItem * 1e6) / 1e6);
  const labels = BigInt(expectedLabels) * price;
  const goldOverhead = ceilDiv(labels * BigInt(Math.round(s.goldOverhead * 10_000)), BPS);
  const rewards = labels + goldOverhead;
  const fee = feeOf(rewards, s.feeBps);
  return { expectedLabels, labels, goldOverhead, rewards, fee, total: rewards + fee };
}

/**
 * The escrow ledger. Signs: funding +, reserve −, release +, reward −, fee −, refund −. A batch reserves its worst case
 * at issue; a paid batch releases it and records reward and fee; a failed or expired batch releases it.
 */
export type LedgerKind = "funding" | "reserve" | "release" | "reward" | "fee" | "refund";

export interface LedgerRow {
  kind: LedgerKind;
  amount: bigint;
}

export interface Escrow {
  funded: bigint;
  reserved: bigint;
  rewards: bigint;
  fees: bigint;
  refunded: bigint;
  /** What new batches or a refund may use: the sum of every row. */
  available: bigint;
}

export function escrowOf(rows: readonly LedgerRow[]): Escrow {
  const sum = (kind: LedgerKind) => rows.filter((r) => r.kind === kind).reduce((t, r) => t + r.amount, 0n);
  const available = rows.reduce((t, r) => t + r.amount, 0n);
  return {
    funded: sum("funding"),
    reserved: -(sum("reserve") + sum("release")),
    rewards: -sum("reward"),
    fees: -sum("fee"),
    refunded: -sum("refund"),
    available,
  };
}

/** The most items whose labels the escrow can pay for at `price` plus the fee, now. */
export function affordableItems(available: bigint, price: bigint, feeBps: number): number {
  if (price <= 0n) return Number.POSITIVE_INFINITY;
  const perItem = labelsCost(1, price, feeBps).total;
  if (available <= 0n) return 0;
  // A batch's fee is computed on its whole reward, which is at most the sum of per-item fees: per-item is safe.
  return Number(available / perItem);
}

/** "12.5" CKB → shannons; null when the text is not a positive amount with at most 8 decimals. */
export function parseCkb(text: string): bigint | null {
  const m = /^\s*(\d+)(?:\.(\d{1,8}))?\s*$/.exec(text);
  if (!m) return null;
  const value = BigInt(m[1]!) * SHANNONS_PER_CKB + BigInt((m[2] ?? "").padEnd(8, "0") || "0");
  return value > 0n ? value : null;
}

/** Shannons → "12.5" (trailing zeros trimmed). */
export function formatCkb(shannons: bigint): string {
  const negative = shannons < 0n;
  const abs = negative ? -shannons : shannons;
  const whole = abs / SHANNONS_PER_CKB;
  const frac = (abs % SHANNONS_PER_CKB).toString().padStart(8, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** "12.5" in a currency with 8 decimals (CKB and RUSD both) → base units; null when it is not a positive amount. */
export const parseAmount = parseCkb;
/** Base units of CKB or RUSD → "12.5". */
export const formatAmount = formatCkb;
/** "12.5 RUSD", "100 CKB". */
export const amountText = (units: bigint, currency: string): string => `${formatCkb(units)} ${currency}`;
