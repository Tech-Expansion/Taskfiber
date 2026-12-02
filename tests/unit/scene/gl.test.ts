import { describe, expect, it } from "vitest";
import { pickPixelRatio, ribbonMesh, sceneMode } from "~/components/scene/gl";

describe("sceneMode", () => {
  it("falls back without WebGL, draws one frame for reduced motion, animates otherwise", () => {
    expect(sceneMode({ webgl: false, reducedMotion: false })).toBe("fallback");
    expect(sceneMode({ webgl: false, reducedMotion: true })).toBe("fallback");
    expect(sceneMode({ webgl: true, reducedMotion: true })).toBe("still");
    expect(sceneMode({ webgl: true, reducedMotion: false })).toBe("animate");
  });
});

describe("pickPixelRatio", () => {
  it("caps the ratio at 1.25 on touch screens and 1.5 with a mouse, and never raises it", () => {
    expect(pickPixelRatio(3, true)).toBe(1.25);
    expect(pickPixelRatio(2, false)).toBe(1.5);
    expect(pickPixelRatio(1, false)).toBe(1);
    expect(pickPixelRatio(1, true)).toBe(1);
  });
});

describe("ribbonMesh", () => {
  it("has two vertices per point (one per side) and two triangles per segment, for every strand", () => {
    const m = ribbonMesh(3, 10);
    // 3 strands × (10 segments + 1 points) × 2 sides
    expect(m.vertexCount).toBe(3 * 11 * 2);
    // 3 strands × 10 segments × 2 triangles × 3 indices
    expect(m.indices.length).toBe(3 * 10 * 6);
    // u, side, strand per vertex
    expect(m.attrs.length).toBe(m.vertexCount * 3);
    expect(Array.from(m.attrs.slice(0, 6))).toEqual([0, -1, 0, 0, 1, 0]);
    expect(Math.max(...m.indices)).toBeLessThan(m.vertexCount);
  });

  it("runs u from 0 to 1 along each strand and numbers the strands", () => {
    const m = ribbonMesh(2, 4);
    const last = (m.vertexCount - 1) * 3;
    expect(Array.from(m.attrs.slice(last, last + 3))).toEqual([1, 1, 1]);
  });

  it("uses 32-bit indices when 16 bits are not enough", () => {
    expect(ribbonMesh(26, 360).indices).toBeInstanceOf(Uint16Array);
    expect(ribbonMesh(40, 1000).indices).toBeInstanceOf(Uint32Array);
  });
});
