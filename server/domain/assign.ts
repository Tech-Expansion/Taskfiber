import type { QcSettings } from "./config";

/**
 * Batch composition (docs/PRD.md, step 2): up to batchSize − batchGold real items plus batchGold hidden gold items, in
 * random order. The caller passes only items this worker has never been assigned (labelled or in a batch), so no item
 * reaches the same worker twice, and only items that still want a label beyond those already out in open batches.
 */

export type Slot = "first" | "second" | "audit" | "tiebreak";

export interface RealCandidate {
  itemId: string;
  /** The label the item wants next. */
  slot: Slot;
  /** Order of creation (smaller = older); older items are finished first within a slot. */
  order: number;
}

export interface BatchEntry {
  itemId: string;
  isGold: boolean;
  slot: Slot | "gold";
}

export type ComposeResult =
  | { ok: true; entries: BatchEntry[]; realCount: number; goldCount: number }
  | { ok: false; reason: "no_items" | "no_gold" | "budget" };

/** Items that complete a started item go first: a tiebreak, then an audit, then a second label, then new items. */
const SLOT_PRIORITY: Record<Slot, number> = { tiebreak: 0, audit: 1, second: 2, first: 3 };

export interface ComposeArgs {
  real: readonly RealCandidate[];
  /** Gold item ids this worker has never seen (qualification included). */
  gold: readonly string[];
  /** The most items, gold included, the project's escrow can pay for now; Infinity when unlimited. */
  affordableItems: number;
  s: QcSettings;
  /** Uniform in [0, 1). */
  random: () => number;
}

export function composeBatch({ real, gold, affordableItems, s, random }: ComposeArgs): ComposeResult {
  if (real.length === 0) return { ok: false, reason: "no_items" };
  if (gold.length < s.batchGold) return { ok: false, reason: "no_gold" };
  const realLimit = Math.min(s.batchSize - s.batchGold, Math.floor(affordableItems) - s.batchGold);
  if (realLimit < 1) return { ok: false, reason: "budget" };

  const chosenReal = [...real]
    .sort((a, b) => SLOT_PRIORITY[a.slot] - SLOT_PRIORITY[b.slot] || a.order - b.order)
    .slice(0, realLimit)
    .map<BatchEntry>((c) => ({ itemId: c.itemId, isGold: false, slot: c.slot }));
  const chosenGold = shuffle([...gold], random)
    .slice(0, s.batchGold)
    .map<BatchEntry>((itemId) => ({ itemId, isGold: true, slot: "gold" }));

  return {
    ok: true,
    entries: shuffle([...chosenReal, ...chosenGold], random),
    realCount: chosenReal.length,
    goldCount: chosenGold.length,
  };
}

/** Picks `count` qualification items at random from the worker's unseen gold; null when there are not enough. */
export function pickQualificationItems(gold: readonly string[], s: QcSettings, random: () => number): string[] | null {
  if (gold.length < s.qualificationItems) return null;
  return shuffle([...gold], random).slice(0, s.qualificationItems);
}

/** Fisher–Yates, in place, with the given random source. */
export function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}
