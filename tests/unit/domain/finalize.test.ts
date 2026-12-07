import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS as S } from "~/server/domain/config";
import { confidenceOf, decideItem, settleAtClose, type Vote } from "~/server/domain/finalize";

const high = (workerId: string, value: string, weight = 0.95): Vote => ({ workerId, value, tier: "high", weight });
const medium = (workerId: string, value: string, weight = 0.85): Vote => ({ workerId, value, tier: "medium", weight });
const never = () => {
  throw new Error("the audit must not be drawn here");
};
const audit = (result: boolean) => () => result;

describe("item finalization", () => {
  it("wants a first label when it has none", () => {
    expect(decideItem([], undefined, S, never)).toEqual({
      state: { status: "open", labelsNeeded: 1, slot: "first" },
      audited: undefined,
      auditMissFor: null,
    });
  });

  it("finalizes a high-trust first label that is not sampled for audit", () => {
    const d = decideItem([high("w1", "cat")], undefined, S, audit(false));
    expect(d.audited).toBe(false);
    expect(d.state).toEqual({ status: "final", finalLabel: "cat", agreement: "1 high-trust", confidence: 0.95 });
  });

  it("sends a sampled high-trust first label to audit", () => {
    const d = decideItem([high("w1", "cat")], undefined, S, audit(true));
    expect(d.audited).toBe(true);
    expect(d.state).toEqual({ status: "open", labelsNeeded: 1, slot: "audit" });
  });

  it("keeps a stored audit decision instead of drawing again", () => {
    expect(decideItem([high("w1", "cat")], true, S, never).state).toMatchObject({ status: "open", slot: "audit" });
    expect(decideItem([high("w1", "cat")], false, S, never).state).toMatchObject({ status: "final" });
  });

  it("always sends a medium-trust first label to a second worker, without drawing an audit", () => {
    const d = decideItem([medium("w1", "cat")], undefined, S, never);
    expect(d.audited).toBeUndefined();
    expect(d.state).toEqual({ status: "open", labelsNeeded: 1, slot: "second" });
  });

  it("finalizes 2/2 when the second label agrees", () => {
    const d = decideItem([medium("w1", "cat"), high("w2", "Cat")], undefined, S, never);
    expect(d.state).toMatchObject({ status: "final", finalLabel: "cat", agreement: "2/2" });
    expect(d.auditMissFor).toBeNull();
  });

  it("finalizes an agreeing audit as 2/2 with no miss", () => {
    const d = decideItem([high("w1", "dog"), medium("w2", "dog")], true, S, never);
    expect(d.state).toMatchObject({ status: "final", agreement: "2/2" });
    expect(d.auditMissFor).toBeNull();
  });

  it("asks for a tiebreak when the second label disagrees, with no miss outside an audit", () => {
    const d = decideItem([medium("w1", "cat"), medium("w2", "dog")], undefined, S, never);
    expect(d.state).toEqual({ status: "open", labelsNeeded: 1, slot: "tiebreak" });
    expect(d.auditMissFor).toBeNull();
  });

  it("gives the first worker an audit miss when the audit disagrees", () => {
    const d = decideItem([high("w1", "cat"), medium("w2", "dog")], true, S, never);
    expect(d.state).toMatchObject({ status: "open", slot: "tiebreak" });
    expect(d.auditMissFor).toBe("w1");
  });

  it("does not repeat the audit miss once the tiebreak arrives", () => {
    const d = decideItem([high("w1", "cat"), medium("w2", "dog"), high("w3", "cat")], true, S, never);
    expect(d.auditMissFor).toBeNull();
    expect(d.state).toMatchObject({ status: "final", finalLabel: "cat", agreement: "2/3 tiebreak" });
  });

  it("takes the trust-weighted majority of three", () => {
    const d = decideItem([medium("w1", "A"), medium("w2", "B"), high("w3", "B")], undefined, S, never);
    expect(d.state).toMatchObject({ status: "final", finalLabel: "B", agreement: "2/3 tiebreak" });
  });

  it("marks needs review when all three differ", () => {
    const d = decideItem([medium("w1", "cat"), medium("w2", "dog"), high("w3", "other")], undefined, S, never);
    expect(d.state).toEqual({ status: "needs_review", agreement: "needs review" });
  });

  it("marks needs review at two disagreeing labels when the maximum is 2", () => {
    const d = decideItem([medium("w1", "cat"), medium("w2", "dog")], undefined, { ...S, maxLabels: 2 }, never);
    expect(d.state).toEqual({ status: "needs_review", agreement: "needs review" });
  });

  it("refuses more labels than the maximum", () => {
    const votes = [medium("a", "x"), medium("b", "y"), medium("c", "z"), medium("d", "x")];
    expect(() => decideItem(votes, undefined, S, never)).toThrow(/at most 3/);
  });
});

describe("confidence", () => {
  it("is the voter's accuracy for one label", () => {
    expect(confidenceOf([high("a", "x", 0.92)], [high("a", "x", 0.92)])).toBe(0.92);
  });

  it("is the mean accuracy for 2/2", () => {
    const votes = [high("a", "x", 1), medium("b", "x", 0.8)];
    expect(confidenceOf(votes, votes)).toBe(0.9);
  });

  it("scales by the weighted share for 2/3", () => {
    const a = high("a", "x", 1);
    const b = medium("b", "x", 0.8);
    const c = medium("c", "y", 0.9);
    // (1.8 / 2.7) × 0.9 = 0.6
    expect(confidenceOf([a, b], [a, b, c])).toBe(0.6);
  });

  it("is 0 without winners", () => {
    expect(confidenceOf([], [])).toBe(0);
  });
});

describe("settling an item when its project closes", () => {
  it("leaves an item without labels alone", () => {
    expect(settleAtClose([])).toBeNull();
  });

  it("delivers a lone label marked unconfirmed, with its worker's accuracy as confidence", () => {
    expect(settleAtClose([medium("w1", "cat", 0.83)])).toEqual({ status: "final", finalLabel: "cat", agreement: "1 label, unconfirmed", confidence: 0.83 });
  });

  it("delivers a lone high-trust label that was waiting for its audit the same way", () => {
    expect(settleAtClose([high("w1", "dog")])).toEqual({ status: "final", finalLabel: "dog", agreement: "1 label, unconfirmed", confidence: 0.95 });
  });

  it("sends two labels that disagree to the requester", () => {
    expect(settleAtClose([high("w1", "cat"), medium("w2", "dog")])).toEqual({ status: "needs_review", agreement: "needs review" });
  });
});
