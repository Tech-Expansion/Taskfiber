import { formatCkb, SHANNONS_PER_CKB } from "./money";

/**
 * A channel paid with the node's own CKB (the node panel's "Open channel"): TaskFiber's node opens it, and the visitor's
 * node accepts with a share it pays from its on-chain CKB. Shared by the server (services/nodes.ts) and the form
 * (components/node/node-wallet.tsx), so both apply the same numbers.
 */

/** Least share: the channel reserve (about 100 CKB, never spendable) plus 50 CKB to pay with. */
export const MIN_OWN_SHARE_CKB = 150;
export const MAX_OWN_SHARE_CKB = 100_000;
/** Channels from a node's own CKB that may be open (or opening) at once: each holds some of the platform's CKB too. */
export const MAX_OWN_CHANNELS = 3;
/** CKB the node keeps on chain beyond its share: the funding transaction's change cell (at least 61) and its fee. */
export const CHANGE_AND_FEE_CKB = 62;
/** Above this the form does not suggest more: a share is easy to raise, and CKB in a channel is out of the wallet. */
const SUGGESTED_MAX_CKB = 1_000;

const GROUPING = /[,\s_]/g;

/** A typed share as whole CKB ("1,200" and "1 200" read as 1200), or null. */
export function parseShare(text: string): number | null {
  const digits = text.replace(GROUPING, "");
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

/** The most whole CKB the node can put in from `balance` shannons, keeping the change and the fee (0 when it holds less). */
export function largestShare(balance: bigint): number {
  return Math.max(0, Number(balance / SHANNONS_PER_CKB) - CHANGE_AND_FEE_CKB);
}

/**
 * The share the form starts with: what the page asks for (a project's budget plus the reserve), else the most the
 * balance allows up to 1,000 CKB; never below the minimum.
 */
export function defaultShare(balance: bigint | null, suggested?: number): number {
  const base = suggested ?? (balance === null ? MIN_OWN_SHARE_CKB : Math.min(largestShare(balance), SUGGESTED_MAX_CKB));
  return Math.max(MIN_OWN_SHARE_CKB, Math.ceil(base));
}

/** Why a share cannot be used, or null. `balance` null: not read yet, so only the amount itself is checked. */
export function shareProblem(share: number | null, balance: bigint | null): string | null {
  if (share === null) return "Type a whole CKB amount.";
  if (share < MIN_OWN_SHARE_CKB || share > MAX_OWN_SHARE_CKB) {
    return `Put in at least ${MIN_OWN_SHARE_CKB} CKB (about 100 of it stays in the channel as its reserve) and at most ${MAX_OWN_SHARE_CKB}.`;
  }
  const need = BigInt(share + CHANGE_AND_FEE_CKB) * SHANNONS_PER_CKB;
  if (balance !== null && balance < need) {
    return `Your node needs ${formatCkb(need)} CKB on chain first: its share plus ${CHANGE_AND_FEE_CKB} CKB for the change and the fee (it has ${formatCkb(balance)} CKB).`;
  }
  return null;
}
