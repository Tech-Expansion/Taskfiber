import { describe, expect, it } from "vitest";
import { plural } from "~/lib/format";

describe("plural", () => {
  it("uses the singular for exactly one and the plural otherwise", () => {
    expect(plural(1, "item")).toBe("1 item");
    expect(plural(0, "item")).toBe("0 items");
    expect(plural(13, "payout")).toBe("13 payouts");
  });

  it("takes an irregular plural", () => {
    expect(plural(2, "batch", "batches")).toBe("2 batches");
    expect(plural(1, "batch", "batches")).toBe("1 batch");
  });
});
