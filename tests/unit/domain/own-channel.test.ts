import { describe, expect, it } from "vitest";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { CHANGE_AND_FEE_CKB, MIN_OWN_SHARE_CKB, defaultShare, largestShare, parseShare, shareProblem } from "~/server/domain/own-channel";

describe("the share of a channel from the node's own CKB", () => {
  it("reads a typed whole CKB amount, with or without group separators", () => {
    expect(parseShare("250")).toBe(250);
    expect(parseShare(" 1,200 ")).toBe(1200);
    expect(parseShare("1 200")).toBe(1200);
    expect(parseShare("250.5")).toBeNull();
    expect(parseShare("")).toBeNull();
    expect(parseShare("abc")).toBeNull();
  });

  it("keeps 62 CKB on chain for the change and the fee", () => {
    expect(CHANGE_AND_FEE_CKB).toBe(62);
    expect(largestShare(400n * CKB)).toBe(338);
    expect(largestShare(400n * CKB + 99_999_999n)).toBe(338); // fractions of a CKB do not count
    expect(largestShare(50n * CKB)).toBe(0);
  });

  it("suggests what the page asks for, else the most the balance allows up to 1,000, never below the minimum", () => {
    expect(defaultShare(5_000n * CKB, 183)).toBe(183);
    expect(defaultShare(5_000n * CKB, 90)).toBe(MIN_OWN_SHARE_CKB);
    expect(defaultShare(5_000n * CKB)).toBe(1_000);
    expect(defaultShare(400n * CKB)).toBe(338);
    expect(defaultShare(null)).toBe(MIN_OWN_SHARE_CKB);
    expect(defaultShare(0n)).toBe(MIN_OWN_SHARE_CKB);
  });

  it("says what stops a share: not a number, below the minimum, or more than the node holds", () => {
    expect(shareProblem(null, 1_000n * CKB)).toMatch(/whole CKB/);
    expect(shareProblem(MIN_OWN_SHARE_CKB - 1, 1_000n * CKB)).toMatch(/at least 150 CKB/);
    expect(shareProblem(300, 300n * CKB)).toMatch(/362 CKB on chain.*has 300 CKB/);
    expect(shareProblem(300, 362n * CKB)).toBeNull();
    // Balance not read yet: only the amount itself is checked.
    expect(shareProblem(300, null)).toBeNull();
  });
});
