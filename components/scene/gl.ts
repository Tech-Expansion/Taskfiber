/**
 * A small WebGL helper for TaskFiber's two scenes (the background trails and the landing page's fiber knot). It draws
 * strands as soft screen-space ribbons whose curves are computed in the vertex shader from the time, so the CPU does
 * almost nothing per frame. GLSL 100 only, so the same shaders run on WebGL 1 and WebGL 2 (every browser TaskFiber
 * supports, phones included). No dependency.
 *
 * Each scene has three modes: "animate"; "still" (one frame, for visitors who prefer reduced motion); "fallback" (no
 * WebGL, or the context was lost: the page shows its CSS background instead).
 */

export type SceneMode = "animate" | "still" | "fallback";

export function sceneMode(env: { webgl: boolean; reducedMotion: boolean }): SceneMode {
  if (!env.webgl) return "fallback";
  return env.reducedMotion ? "still" : "animate";
}

/** Device pixels per CSS pixel to render at: lower on touch screens (phones), where fill rate and battery matter most. */
export function pickPixelRatio(dpr: number, coarsePointer: boolean): number {
  return Math.min(dpr, coarsePointer ? 1.25 : 1.5);
}

/** Seconds between drawn frames, at least: 30 a second on touch screens (battery), 60 with a mouse (a 120 or 144 Hz
 * screen would otherwise draw twice as often for no visible gain). */
export function minFrameInterval(coarsePointer: boolean): number {
  return coarsePointer ? 1 / 30 : 1 / 60;
}

/** WebGL drawn by the CPU (no usable GPU, a VM, a blocklisted driver): animating there starves the page, and the browser
 * Fiber node with it. Measured 2026-12-02: Playwright's WebKit on Windows fell to 5-13 frames a second, with the page's
 * own work delayed up to 80 ms. */
export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render driver/i.test(renderer);
}

/**
 * Watches the frames a scene really manages. If, after `warmup` seconds, it draws fewer than `minFps` over the last
 * `window` seconds, `frame` returns true: the scene should settle on a still frame. A gap of more than `maxGap` between
 * two frames means the page, not the scene, was busy (loading, the node's WASM compiling): the measurement starts again.
 * Three such gaps in a row, though, mean every frame is that slow, and settle too.
 */
export class FrameGovernor {
  private start: number | null = null;
  private last: number | null = null;
  private times: number[] = [];
  private longGaps = 0;
  constructor(
    private readonly minFps: number,
    private readonly warmup = 2,
    private readonly window = 4,
    private readonly maxGap = 0.5,
  ) {}

  /** `t`: seconds (any clock). */
  frame(t: number): boolean {
    if (this.last !== null && t - this.last > this.maxGap) {
      this.longGaps++;
      this.last = t;
      this.start = t;
      this.times = [];
      return this.longGaps >= 3;
    }
    this.longGaps = 0;
    this.last = t;
    this.start ??= t;
    if (t - this.start < this.warmup) return false;
    this.times.push(t);
    while (this.times.length && this.times[0]! <= t - this.window) this.times.shift();
    if (t - this.start - this.warmup < this.window) return false;
    return this.times.length / this.window < this.minFps;
  }
}

/**
 * The ribbons' vertices: for each strand, `segments + 1` points along it, each with two vertices (side −1 and +1).
 * Per vertex: u (0..1 along the strand), side, strand index. Two triangles per segment.
 */
export function ribbonMesh(strands: number, segments: number): { attrs: Float32Array; indices: Uint16Array | Uint32Array; vertexCount: number } {
  const points = segments + 1;
  const vertexCount = strands * points * 2;
  const attrs = new Float32Array(vertexCount * 3);
  const indices = vertexCount > 65535 ? new Uint32Array(strands * segments * 6) : new Uint16Array(strands * segments * 6);
  let a = 0;
  let k = 0;
  for (let s = 0; s < strands; s++) {
    const first = s * points * 2;
    for (let p = 0; p < points; p++) {
      const u = p / segments;
      attrs.set([u, -1, s, u, 1, s], a);
      a += 6;
      if (p < segments) {
        const v = first + p * 2;
        indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k);
        k += 6;
      }
    }
  }
  return { attrs, indices, vertexCount };
}

/**
 * The vertex shader shared by both scenes. The scene's GLSL must define `vec3 curve(float u, float s)` (a point of
 * strand s at u in 0..1) and `vec4 project(vec3 p)` (clip coordinates). Vertices behind the camera are dropped.
 */
export function ribbonVertex(sceneGlsl: string): string {
  return `precision highp float;
attribute float a_u;
attribute float a_side;
attribute float a_strand;
uniform float u_time;
uniform vec2 u_res;
uniform float u_width;
uniform float u_step;
uniform vec2 u_pointer;
varying float v_u;
varying float v_side;
varying float v_strand;
varying float v_depth;
${sceneGlsl}
void main() {
  vec4 c0 = project(curve(a_u, a_strand));
  vec4 c1 = project(curve(a_u + u_step, a_strand));
  v_u = a_u;
  v_side = a_side;
  v_strand = a_strand;
  v_depth = c0.w;
  if (c0.w < 0.05 || c1.w < 0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 half_res = u_res * 0.5;
  vec2 dir = (c1.xy / c1.w - c0.xy / c0.w) * half_res;
  float len = length(dir);
  vec2 n = len > 0.0001 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  vec2 off = n * a_side * u_width / half_res;
  gl_Position = vec4(c0.xy + off * c0.w, 0.0, c0.w);
}`;
}

/**
 * Fragment shader header: a uniform used by both shaders (u_time) must have the same precision in each, and the vertex
 * shader's default is highp. Devices without highp in fragment shaders fail to link and get the fallback.
 */
export const FRAGMENT_HEADER = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

export interface SceneSpec {
  vertex: string;
  fragment: string;
  strands: number;
  segments: number;
  /** Ribbon half-width in CSS pixels (the soft glow included). */
  width: number;
  /** Seconds into the animation for the still frame. */
  stillTime?: number;
  /** While this returns true, frames are skipped (e.g. the canvas is scrolled out of view). */
  paused?: () => boolean;
  /** Extra uniforms, set before each frame. */
  uniforms?: (gl: WebGLRenderingContext, prog: WebGLProgram, time: number) => void;
}

type GL = WebGLRenderingContext | WebGL2RenderingContext;

function compile(gl: GL, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn("scene shader:", gl.getShaderInfoLog(sh));
    return null;
  }
  return sh;
}

/** The GPU's name: Firefox gives it plainly; Chrome and Safari give "WebKit WebGL" unless asked through the extension. */
function rendererName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const plain = String(gl.getParameter(gl.RENDERER) ?? "");
  if (plain && !/^webkit webgl$/i.test(plain)) return plain;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? plain) : plain;
}

/**
 * Starts a scene on `canvas` and reports its mode (also after a context loss or restore). Returns the clean-up.
 * Frames: requestAnimationFrame, none while the tab is hidden, at most 30 per second on touch screens and 60 with a mouse.
 */
export function mountScene(canvas: HTMLCanvasElement, spec: SceneSpec, onMode: (m: SceneMode) => void): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  // No MSAA on touch screens: the ribbons' edges are already soft, and multisampling costs fill rate on a phone's GPU.
  const attrsOpts: WebGLContextAttributes = { alpha: true, antialias: !coarse, premultipliedAlpha: false, depth: false, powerPreference: "low-power" };
  const gl = (canvas.getContext("webgl2", attrsOpts) ?? canvas.getContext("webgl", attrsOpts)) as GL | null;
  if (!gl) {
    onMode("fallback");
    return () => undefined;
  }
  let mode: SceneMode = sceneMode({ webgl: true, reducedMotion: reduced });
  // CPU-drawn WebGL: one still frame from the start (isSoftwareRenderer).
  if (mode === "animate" && isSoftwareRenderer(rendererName(gl))) {
    mode = "still";
    canvas.dataset.settled = "software";
  }
  let governor: FrameGovernor | null = null;
  const mesh = ribbonMesh(spec.strands, spec.segments);
  let prog: WebGLProgram | null = null;
  let loc: { u: number; side: number; strand: number; time: WebGLUniformLocation | null; res: WebGLUniformLocation | null; width: WebGLUniformLocation | null; step: WebGLUniformLocation | null } | null = null;
  let raf = 0;
  let lost = false;
  let time = spec.stillTime ?? 30;
  let last = 0;
  let ratio = 1;
  // Set by ResizeObserver and window resize: the canvas size is read only then, not on every frame.
  let needsResize = true;

  const init = (): boolean => {
    const is2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
    if (mesh.indices instanceof Uint32Array && !is2 && !gl.getExtension("OES_element_index_uint")) return false;
    const vs = compile(gl, gl.VERTEX_SHADER, spec.vertex);
    const fs = compile(gl, gl.FRAGMENT_SHADER, spec.fragment);
    const p = gl.createProgram();
    if (!vs || !fs || !p) return false;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn("scene program:", gl.getProgramInfoLog(p));
      return false;
    }
    prog = p;
    gl.useProgram(p);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.attrs, gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    loc = {
      u: gl.getAttribLocation(p, "a_u"),
      side: gl.getAttribLocation(p, "a_side"),
      strand: gl.getAttribLocation(p, "a_strand"),
      time: gl.getUniformLocation(p, "u_time"),
      res: gl.getUniformLocation(p, "u_res"),
      width: gl.getUniformLocation(p, "u_width"),
      step: gl.getUniformLocation(p, "u_step"),
    };
    [loc.u, loc.side, loc.strand].forEach((l, i) => {
      if (l < 0) return;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, 1, gl.FLOAT, false, 12, i * 4);
    });
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    return true;
  };

  const resize = () => {
    ratio = pickPixelRatio(window.devicePixelRatio || 1, coarse);
    const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const draw = () => {
    if (!prog || !loc || lost) return;
    if (needsResize) {
      resize();
      needsResize = false;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(loc.time, time);
    gl.uniform2f(loc.res, canvas.width, canvas.height);
    gl.uniform1f(loc.width, spec.width * ratio);
    gl.uniform1f(loc.step, 1 / spec.segments);
    spec.uniforms?.(gl, prog, time);
    gl.drawElements(gl.TRIANGLES, mesh.indices.length, mesh.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = last ? (now - last) / 1000 : 0;
    // A little under the interval, so a display at exactly that rate does not skip every other frame.
    if (dt > 0 && dt < minFrameInterval(coarse) * 0.92) return;
    last = now;
    if (spec.paused?.()) {
      governor = null;
      return;
    }
    time += Math.min(dt, 0.1);
    draw();
    // Too slow to animate (a weak or CPU-drawn GPU): keep this frame and stop, so the page and the node stay responsive.
    governor ??= new FrameGovernor(coarse ? 12 : 20);
    if (governor.frame(now / 1000)) settle("slow");
  };

  const settle = (reason: string) => {
    stop();
    mode = "still";
    canvas.dataset.settled = reason;
    onMode("still");
  };

  const start = () => {
    if (lost || raf || mode !== "animate" || document.hidden) return;
    last = 0;
    governor = null;
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const onVisibility = () => (document.hidden ? stop() : start());
  const onResize = () => {
    needsResize = true;
    if (mode === "still") draw();
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    stop();
    prog = null;
    onMode("fallback");
  };
  const onRestored = () => {
    lost = false;
    needsResize = true;
    if (!init()) return;
    onMode(mode);
    if (mode === "still") draw();
    else start();
  };

  if (!init()) {
    // Free the context at once: browsers cap live contexts, and this one will never draw.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    onMode("fallback");
    return () => undefined;
  }
  onMode(mode);
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
  ro?.observe(canvas);
  window.addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onVisibility);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  if (mode === "still") draw();
  else start();

  return () => {
    stop();
    ro?.disconnect();
    window.removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onVisibility);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    // Free the GPU context now rather than at garbage collection (browsers cap live contexts).
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
