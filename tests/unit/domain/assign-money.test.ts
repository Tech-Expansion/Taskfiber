import { describe, expect, it } from "vitest";
import { composeBatch, pickQualificationItems, shuffle, type RealCandidate } from "~/server/domain/assign";
import { DEFAULT_SETTINGS as S } from "~/server/domain/config";
import {
  affordableItems,
  ceilDiv,
  escrowOf,
  estimateBudget,
  feeOf,
  formatCkb,
  labelsCost,
  parseCkb,
  SHANNONS_PER_CKB as CKB,
} from "~/server/domain/money";

/** A deterministic random source (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fresh = (n: number, slot: RealCandidate["slot"] = "first", from = 0): RealCandidate[] =>
  Array.from({ length: n }, (_, i) => ({ itemId: `${slot}-${from + i}`, slot, order: from + i }));
const goldIds = (n: number) => Array.from({ length: n }, (_, i) => `g${i}`);

describe("batch composition", () => {
  it("makes 18 real + 2 gold items with no duplicates", () => {
    const r = composeBatch({ real: fresh(40), gold: goldIds(30), affordableItems: Infinity, s: S, random: seeded(1) });
    if (!r.ok) throw new Error(r.reason);
    expect(r.realCount).toBe(18);
    expect(r.goldCount).toBe(2);
    expect(r.entries).toHaveLength(20);
    expect(new Set(r.entries.map((e) => e.itemId)).size).toBe(20);
    expect(r.entries.filter((e) => e.isGold).every((e) => e.slot === "gold")).toBe(true);
  });

  it("mixes the gold items in at random positions", () => {
    const positions = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const r = composeBatch({ real: fresh(40), gold: goldIds(30), affordableItems: Infinity, s: S, random: seeded(seed) });
      if (!r.ok) throw new Error(r.reason);
      r.entries.forEach((e, i) => e.isGold && positions.add(i));
    }
    expect(positions.size).toBeGreaterThan(8);
  });

  it("finishes started items first: tiebreak, audit, second, then new, oldest first", () => {
    const real = [...fresh(10, "first"), ...fresh(5, "second", 100), ...fresh(2, "audit", 200), ...fresh(3, "tiebreak", 300)];
    const r = composeBatch({ real, gold: goldIds(5), affordableItems: Infinity, s: { ...S, batchSize: 12 }, random: seeded(2) });
    if (!r.ok) throw new Error(r.reason);
    // 10 real places: 3 tiebreaks + 2 audits + 5 seconds fill them, so no new item gets in.
    const slots = r.entries.filter((e) => !e.isGold).map((e) => e.slot).sort();
    expect(slots).toEqual(["audit", "audit", "second", "second", "second", "second", "second", "tiebreak", "tiebreak", "tiebreak"]);
  });

  it("takes the oldest new items first", () => {
    const r = composeBatch({ real: fresh(30), gold: goldIds(5), affordableItems: Infinity, s: S, random: seeded(8) });
    if (!r.ok) throw new Error(r.reason);
    const ids = r.entries.filter((e) => !e.isGold).map((e) => Number(e.itemId.split("-")[1])).sort((a, b) => a - b);
    expect(ids).toEqual(Array.from({ length: 18 }, (_, i) => i));
  });

  it("makes a smaller last batch when few real items are left", () => {
    const r = composeBatch({ real: fresh(5), gold: goldIds(10), affordableItems: Infinity, s: S, random: seeded(3) });
    if (!r.ok) throw new Error(r.reason);
    expect(r.realCount).toBe(5);
    expect(r.goldCount).toBe(2);
  });

  it("stops at what the escrow can pay for", () => {
    const r = composeBatch({ real: fresh(40), gold: goldIds(10), affordableItems: 7, s: S, random: seeded(4) });
    if (!r.ok) throw new Error(r.reason);
    expect(r.entries).toHaveLength(7);
    expect(composeBatch({ real: fresh(40), gold: goldIds(10), affordableItems: 2, s: S, random: seeded(4) })).toEqual({ ok: false, reason: "budget" });
  });

  it("says why it cannot make a batch", () => {
    expect(composeBatch({ real: [], gold: goldIds(10), affordableItems: Infinity, s: S, random: seeded(5) })).toEqual({ ok: false, reason: "no_items" });
    expect(composeBatch({ real: fresh(3), gold: goldIds(1), affordableItems: Infinity, s: S, random: seeded(5) })).toEqual({ ok: false, reason: "no_gold" });
  });

  it("picks 10 qualification items from unseen gold, or none when too few", () => {
    const picked = pickQualificationItems(goldIds(30), S, seeded(6));
    expect(picked).toHaveLength(10);
    expect(new Set(picked).size).toBe(10);
    expect(pickQualificationItems(goldIds(9), S, seeded(6))).toBeNull();
  });

  it("shuffles in place and keeps every element", () => {
    const items = [1, 2, 3, 4, 5, 6];
    expect(shuffle(items, seeded(7)).slice().sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("money", () => {
  it("rounds division and fees up", () => {
    expect(ceilDiv(10n, 3n)).toBe(4n);
    expect(ceilDiv(9n, 3n)).toBe(3n);
    expect(feeOf(1n, 1200)).toBe(1n);
    expect(feeOf(100n * CKB, 1200)).toBe(12n * CKB);
  });

  it("estimates the PRD example: 100 items at 1 CKB = 172.48 CKB", () => {
    const e = estimateBudget(100, CKB, S);
    expect(e.expectedLabels).toBe(140);
    expect(formatCkb(e.labels)).toBe("140");
    expect(formatCkb(e.goldOverhead)).toBe("14");
    expect(formatCkb(e.rewards)).toBe("154");
    expect(formatCkb(e.fee)).toBe("18.48");
    expect(formatCkb(e.total)).toBe("172.48");
  });

  it("prices labels with the fee", () => {
    expect(labelsCost(20, CKB, 1200)).toEqual({ reward: 20n * CKB, fee: 240_000_000n, total: 2_240_000_000n });
  });

  it("keeps the escrow balance across reserve, pay and refund", () => {
    const e = escrowOf([
      { kind: "funding", amount: 200n },
      { kind: "reserve", amount: -50n },
      { kind: "release", amount: 50n },
      { kind: "reward", amount: -40n },
      { kind: "fee", amount: -5n },
      { kind: "reserve", amount: -30n },
      { kind: "refund", amount: -100n },
    ]);
    expect(e).toEqual({ funded: 200n, reserved: 30n, rewards: 40n, fees: 5n, refunded: 100n, available: 25n });
  });

  it("counts affordable items with the fee", () => {
    expect(affordableItems(10n * CKB, CKB, 1200)).toBe(8); // 1.12 CKB per item
    expect(affordableItems(0n, CKB, 1200)).toBe(0);
    expect(affordableItems(-5n, CKB, 1200)).toBe(0);
    expect(affordableItems(5n, 0n, 1200)).toBe(Infinity);
  });

  it("parses and formats CKB amounts", () => {
    expect(parseCkb("12.5")).toBe(1_250_000_000n);
    expect(parseCkb("0.00000001")).toBe(1n);
    expect(parseCkb("1")).toBe(CKB);
    expect(parseCkb("0")).toBeNull();
    expect(parseCkb("1.123456789")).toBeNull();
    expect(parseCkb("abc")).toBeNull();
    expect(formatCkb(1_250_000_000n)).toBe("12.5");
    expect(formatCkb(-CKB)).toBe("-1");
    expect(formatCkb(0n)).toBe("0");
  });
});
