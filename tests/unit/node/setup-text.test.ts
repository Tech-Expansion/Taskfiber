import { describe, expect, it } from "vitest";
import { OPENING_SLOW_MS, openingDetail } from "~/components/node/setup-text";

describe("openingDetail", () => {
  it("says about a minute while the channel's funding is young", () => {
    expect(openingDetail(0)).toBe("The channel's funding transaction is confirming on CKB testnet (about a minute).");
    expect(openingDetail(OPENING_SLOW_MS - 1)).toContain("about a minute");
  });

  it("says when it takes longer than usual, and what to do, after five minutes", () => {
    expect(OPENING_SLOW_MS).toBe(5 * 60_000);
    const slow = openingDetail(OPENING_SLOW_MS);
    expect(slow).toContain("longer than usual");
    expect(slow).toContain("Keep this tab open");
    // Reloading and unlocking did not recover a stalled channel when tried (2026-12-02), so it is not suggested. What is
    // true: TaskFiber gives up on a channel that cannot open (server/engine/jobs.ts) and the page asks for a new one.
    expect(slow).not.toContain("reload");
    expect(slow).toContain("opens a new one");
  });
});
