import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS as S, minGoldItems, readSettings } from "~/server/domain/config";
import { auditMissChecks, evaluateBatch, rollingAccuracy, sameAnswer, scoreQualification, trustTier } from "~/server/domain/qc";

const answers = (correct: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({ answer: i < correct ? "A" : "B", goldAnswer: "A" }));
const checks = (correct: number, total: number) => Array.from({ length: total }, (_, i) => ({ correct: i < correct }));

describe("qualification", () => {
  it("passes at exactly 8 of 10", () => {
    const r = scoreQualification(answers(8, 10), S);
    expect(r).toMatchObject({ correct: 8, total: 10, passed: true });
    expect(r.checks).toHaveLength(10);
  });

  it("fails at 7 of 10", () => {
    expect(scoreQualification(answers(7, 10), S).passed).toBe(false);
  });

  it("passes at 10 of 10", () => {
    expect(scoreQualification(answers(10, 10), S)).toMatchObject({ correct: 10, passed: true });
  });

  it("refuses a test with the wrong number of answers", () => {
    expect(() => scoreQualification(answers(9, 9), S)).toThrow(/10 answers/);
  });

  it("compares answers without case or surrounding spaces", () => {
    expect(sameAnswer(" cat ", "Cat")).toBe(true);
    expect(sameAnswer("cat", "dog")).toBe(false);
  });
});

describe("rolling accuracy and tiers", () => {
  it("is null without checks", () => {
    expect(rollingAccuracy([], 20)).toBeNull();
  });

  it("uses only the last `window` checks", () => {
    // 10 wrong long ago, then 20 right: the window sees only the 20.
    const history = [...checks(0, 10), ...checks(20, 20)];
    expect(rollingAccuracy(history, 20)).toBe(1);
    expect(rollingAccuracy(history, 30)).toBeCloseTo(20 / 30);
  });

  it("maps accuracy to tiers at the configured edges", () => {
    expect(trustTier(0.9, S)).toBe("high");
    expect(trustTier(0.95, S)).toBe("high");
    expect(trustTier(0.8, S)).toBe("medium");
    expect(trustTier(0.89, S)).toBe("medium");
    expect(trustTier(0.79, S)).toBe("blocked");
  });
});

describe("batch evaluation", () => {
  const gold = (a: string, b: string) => [
    { answer: a, goldAnswer: "A" },
    { answer: b, goldAnswer: "A" },
  ];

  it("pays when both gold are right and accuracy stays at least 80%", () => {
    const r = evaluateBatch(gold("A", "A"), checks(8, 10), S); // 10/12
    expect(r).toMatchObject({ passed: true, failure: null, block: false, goldCorrect: 2, goldTotal: 2, tier: "medium" });
    expect(r.accuracy).toBeCloseTo(10 / 12);
    expect(r.newChecks).toEqual([{ correct: true }, { correct: true }]);
  });

  it("does not pay a gold miss but keeps a worker whose accuracy stays high", () => {
    const r = evaluateBatch(gold("A", "B"), checks(10, 10), S); // 11/12
    expect(r).toMatchObject({ passed: false, failure: "gold_miss", block: false, goldCorrect: 1, tier: "high" });
  });

  it("blocks a worker whose accuracy falls below 80%", () => {
    const r = evaluateBatch(gold("A", "B"), checks(8, 10), S); // 9/12 = 0.75
    expect(r).toMatchObject({ passed: false, failure: "low_accuracy", block: true, tier: "blocked" });
  });

  it("blocks on low accuracy even when both gold answers are right", () => {
    // 14 right then 6 wrong (audit misses, say). With 2 more right, the last 20 checks hold 12 + 2 = 14 right: 0.7.
    const prior = checks(14, 20);
    const r = evaluateBatch(gold("A", "A"), prior, S);
    expect(r.accuracy).toBeLessThan(0.8);
    expect(r).toMatchObject({ passed: false, failure: "low_accuracy", block: true });
  });

  it("refuses a batch without gold", () => {
    expect(() => evaluateBatch([], [], S)).toThrow(/gold/);
  });
});

describe("settings", () => {
  it("adds audit misses by weight", () => {
    expect(auditMissChecks(S)).toEqual([{ correct: false }]);
    expect(auditMissChecks({ ...S, auditMissWeight: 2 })).toHaveLength(2);
  });

  it("needs qualification plus one batch of gold", () => {
    expect(minGoldItems(S)).toBe(12);
  });

  it("reads stored settings over the defaults", () => {
    expect(readSettings(null)).toEqual(S);
    expect(readSettings(JSON.stringify({ feeBps: 1000 })).feeBps).toBe(1000);
    expect(readSettings(JSON.stringify({ feeBps: 1000 })).batchSize).toBe(20);
  });
});
