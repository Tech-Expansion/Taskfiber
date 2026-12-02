import { describe, expect, it } from "vitest";
import { FrameGovernor, isSoftwareRenderer, minFrameInterval, pickPixelRatio, ribbonMesh, sceneMode } from "~/components/scene/gl";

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

describe("minFrameInterval", () => {
  it("draws at most 30 frames a second on touch screens and 60 with a mouse (a 144 Hz screen gains nothing)", () => {
    expect(minFrameInterval(true)).toBeCloseTo(1 / 30);
    expect(minFrameInterval(false)).toBeCloseTo(1 / 60);
  });
});

describe("isSoftwareRenderer", () => {
  it("recognises WebGL drawn by the CPU", () => {
    expect(isSoftwareRenderer("Google SwiftShader")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe(true);
    expect(isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(isSoftwareRenderer("Microsoft Basic Render Driver")).toBe(true);
    expect(isSoftwareRenderer("Software Rasterizer")).toBe(true);
  });

  it("leaves real GPUs alone, and unknown names too", () => {
    expect(isSoftwareRenderer("ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)")).toBe(false);
    expect(isSoftwareRenderer("Adreno (TM) 640")).toBe(false);
    expect(isSoftwareRenderer("Apple GPU")).toBe(false);
    expect(isSoftwareRenderer("")).toBe(false);
  });
});

describe("FrameGovernor", () => {
  /** Feeds frames every `step` seconds from `start` to `end`; returns whether the governor asked to settle. */
  const feed = (g: FrameGovernor, step: number, start: number, end: number) => {
    let settle = false;
    for (let t = start; t < end; t += step) settle = g.frame(t) || settle;
    return settle;
  };

  it("never settles a scene that keeps up with its floor", () => {
    expect(feed(new FrameGovernor(12), 1 / 30, 0, 30)).toBe(false);
    expect(feed(new FrameGovernor(12), 1 / 14, 0, 30)).toBe(false);
  });

  it("settles a scene that draws fewer frames than its floor for four seconds, after two to warm up", () => {
    const g = new FrameGovernor(12);
    expect(feed(g, 1 / 5, 0, 5.9)).toBe(false);
    expect(feed(g, 1 / 5, 5.9, 8)).toBe(true);
  });

  it("does not blame the scene for a busy page: a gap over half a second starts the measurement again", () => {
    // 30 fps for 0.3 s, then a 0.6 s stall (page load, a WASM compile, a screenshot), again and again: 10 frames a
    // second on average, under the floor, but the scene draws fast whenever it gets the chance.
    const g = new FrameGovernor(12);
    let settle = false;
    for (let t = 0; t < 40; t += 0.9) settle = feed(g, 1 / 30, t, t + 0.3) || settle;
    expect(settle).toBe(false);
  });

  it("settles a renderer that takes over half a second for each of three frames in a row", () => {
    const g = new FrameGovernor(12);
    expect(feed(g, 1 / 30, 0, 1)).toBe(false);
    expect(feed(g, 0.6, 1, 2.9)).toBe(true);
  });
});
