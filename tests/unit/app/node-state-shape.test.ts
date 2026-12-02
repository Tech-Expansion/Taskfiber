import { describe, expect, it } from "vitest";
import { NODE_STATE_SHAPE } from "~/components/app/node-state-shape";

describe("NODE_STATE_SHAPE", () => {
  it("gives every node state its own shape, so the phone header does not rely on colour alone (WCAG 1.4.1)", () => {
    const tones = ["ok", "warn", "bad", "idle", "busy"] as const;
    const shapes = tones.map((t) => NODE_STATE_SHAPE[t]);
    expect(shapes.every(Boolean)).toBe(true);
    expect(new Set(shapes).size).toBe(tones.length);
  });
});
