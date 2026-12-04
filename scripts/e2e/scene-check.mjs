#!/usr/bin/env node
/**
 * Checks the WebGL scenes (components/scene/: the background on every page; components/landing/fiber-knot.tsx) in one
 * engine:
 * - the page stays cross-origin isolated (the browser Fiber node needs it);
 * - one background canvas, which never takes clicks or focus, draws lines and moves;
 * - reduced motion: one still frame;
 * - a lost WebGL context falls back to the CSS background and comes back on restore;
 * - the canvas follows a viewport resize (phone rotation);
 * - client-side navigation keeps exactly one background canvas (and at most one knot);
 * - white text over the scene keeps its contrast;
 * - without WebGL: the CSS fallback;
 * - no page scrolls sideways at phone width (390 px, or the phone profile's).
 *
 *   BROWSER=chrome|edge|firefox|webkit|iphone|pixel node scripts/e2e/scene-check.mjs [baseUrl]
 *
 * Prints one line per assertion; exits 1 if any fails. SHOTS_DIR: where to save the screenshots it takes.
 */
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const name = process.env.BROWSER ?? "chrome";
const shots = process.env.SHOTS_DIR;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  [${name}] ${label}${detail ? `  (${detail})` : ""}`);
};

const state = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("[data-scene-root]");
    const canvases = document.querySelectorAll("canvas[data-scene]");
    const c = canvases[0];
    return {
      isolated: self.crossOriginIsolated,
      mode: root?.getAttribute("data-scene-mode") ?? null,
      count: canvases.length,
      knots: document.querySelectorAll("canvas[data-knot]").length,
      knotMode: document.querySelector("[data-knot-mode]")?.getAttribute("data-knot-mode") ?? null,
      knotSettled: document.querySelector("canvas[data-knot]")?.dataset.settled ?? null,
      pointerEvents: c ? getComputedStyle(c).pointerEvents : null,
      tabIndex: c ? c.tabIndex : null,
      settled: c?.dataset.settled ?? null,
      width: c?.width ?? 0,
      clientWidth: c?.clientWidth ?? 0,
      dpr: devicePixelRatio,
      coarse: matchMedia("(pointer: coarse)").matches,
    };
  });

const waitMode = (page, mode, timeout = 15_000) =>
  page
    .waitForFunction((m) => document.querySelector("[data-scene-root]")?.getAttribute("data-scene-mode") === m, mode, { timeout })
    .then(() => true, () => false);

/** Hides everything but the scene (and its scrim), so a screenshot shows only what the canvas drew. */
const SCENE_ONLY = "body > *:not([data-scene-root]) { visibility: hidden !important; opacity: 0 !important } [data-scene-root] > div:last-child { display: none !important }";

/**
 * Share of pixels that belong to a drawn line (crimson or a trail), from a PNG, decoded in a blank page. With
 * `bright`, only bright pixels count (the knot's fibers; the background's lines under the scrim stay below it).
 */
async function linePixels(decoder, png, bright = false) {
  return decoder.evaluate(async ([b64, bright]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (bright ? d[i] + d[i + 1] + d[i + 2] > 330 : (d[i] > 70 && d[i] > d[i + 1] + 40) || d[i + 2] > 140) n++;
    }
    return n / (d.length / 4);
  }, [png.toString("base64"), bright]);
}

/**
 * WCAG contrast of an element's text against the brightest part of what is behind it: the text and its halo are hidden,
 * the box is shot three times 400 ms apart (the scene moves), and the 95th percentile of the background's luminance is
 * used. The text's own colour comes from the page (alpha blended over the mean background).
 */
async function textContrast(page, decoder, locator) {
  const el = locator.first();
  // On a phone the element can be below the fold: bring it into view, so the clip is inside the screenshot.
  if (!(await el.scrollIntoViewIfNeeded({ timeout: 15_000 }).then(() => true, () => false))) return null;
  await page.waitForTimeout(300);
  const box = await el.boundingBox();
  if (!box) return null;
  const color = await el.evaluate((e) => getComputedStyle(e).color);
  await el.evaluate((e) => {
    for (const n of [e, ...e.querySelectorAll("*")]) {
      n.dataset.tfStyle = n.getAttribute("style") ?? "";
      n.style.setProperty("color", "transparent", "important");
      n.style.setProperty("text-shadow", "none", "important");
    }
  });
  const shots = [];
  for (let i = 0; i < 3; i++) {
    shots.push((await page.screenshot({ clip: box })).toString("base64"));
    await page.waitForTimeout(400);
  }
  await el.evaluate((e) => {
    for (const n of [e, ...e.querySelectorAll("*")]) {
      n.setAttribute("style", n.dataset.tfStyle ?? "");
      delete n.dataset.tfStyle;
    }
  });
  return decoder.evaluate(
    async ([pngs, color]) => {
      const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const lum = (r, g, b) => 0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
      let worst = 0;
      let sum = [0, 0, 0];
      let n = 0;
      for (const b64 of pngs) {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const ls = [];
        for (let i = 0; i < d.length; i += 4) {
          ls.push(lum(d[i], d[i + 1], d[i + 2]));
          sum = [sum[0] + d[i], sum[1] + d[i + 1], sum[2] + d[i + 2]];
          n++;
        }
        ls.sort((x, y) => x - y);
        worst = Math.max(worst, ls[Math.floor(ls.length * 0.95)] ?? 0);
      }
      // The text colour, as the browser paints it (any CSS colour syntax), blended over the mean background.
      const t = document.createElement("canvas").getContext("2d");
      t.fillStyle = color;
      t.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = t.getImageData(0, 0, 1, 1).data;
      const mean = sum.map((v) => v / n);
      const k = a / 255;
      const text = lum(r * k + mean[0] * (1 - k), g * k + mean[1] * (1 - k), b * k + mean[2] * (1 - k));
      const hi = Math.max(text, worst);
      const lo = Math.min(text, worst);
      return (hi + 0.05) / (lo + 0.05);
    },
    [shots, color],
  );
}

const { browser, context, isPhone, newContext } = await openBrowser(name);
try {
  const page = await context.newPage();
  const decoder = await context.newPage();
  // Headless Chrome throttles the frames of a page that is not in front (2 to 5 fps, while it still reports "visible"),
  // and the scene would settle as too slow: keep the page under test in front.
  await page.bringToFront();
  await page.goto(base);
  // Animating, or (CPU-drawn WebGL) a still frame chosen at start.
  const animated = (await waitMode(page, "animate", 8_000)) || ((await state(page)).settled === "software" && (await waitMode(page, "still", 1_000)));
  const s = await state(page);
  check("landing is cross-origin isolated", s.isolated);
  check("the background scene animates (or starts still on a CPU renderer)", animated, `mode ${s.mode}, settled: ${s.settled ?? "no"}`);
  check("exactly one background canvas", s.count === 1, `found ${s.count}`);
  check("the canvas takes no pointer events", s.pointerEvents === "none", `pointer-events: ${s.pointerEvents}`);
  check("the canvas is out of the tab order", s.tabIndex === -1, `tabIndex ${s.tabIndex}`);

  // The landing page's fiber knot: one canvas, animating, drawing.
  const knotAnimates = await page
    .waitForFunction(() => {
      const mode = document.querySelector("[data-knot-mode]")?.getAttribute("data-knot-mode");
      return mode === "animate" || (mode === "still" && document.querySelector("canvas[data-knot]")?.dataset.settled);
    }, null, { timeout: 15_000 })
    .then(() => true, () => false);
  const ks = await state(page);
  check("the fiber knot animates (or settled on a still frame)", knotAnimates, `mode ${ks.knotMode}, settled: ${ks.knotSettled ?? "no"}`);
  check("exactly one knot canvas", (await state(page)).knots === 1);
  await page.waitForTimeout(1_500);
  if (shots) await page.screenshot({ path: `${shots}/scene-${name}-landing.png` });
  const knotBox = await page.locator("[data-knot-mode]").boundingBox();
  if (knotBox) {
    await page.locator("[data-knot-mode]").scrollIntoViewIfNeeded();
    const k = await page.screenshot({ clip: (await page.locator("[data-knot-mode]").boundingBox()) ?? knotBox, path: shots ? `${shots}/scene-${name}-knot.png` : undefined });
    const knotShare = await linePixels(decoder, k, true);
    check("the fiber knot draws", knotShare > 0.01, `${(knotShare * 100).toFixed(2)} % fiber pixels`);
  } else check("the fiber knot is on the page", false);
  await page.evaluate(() => scrollTo(0, 0));
  await page.addStyleTag({ content: SCENE_ONLY });
  await page.waitForTimeout(200);
  const a = await page.screenshot({ path: shots ? `${shots}/scene-${name}-only.png` : undefined });
  await page.waitForTimeout(600);
  const b = await page.screenshot();
  const share = await linePixels(decoder, a);
  check("the scene draws lines", share > 0.005, `${(share * 100).toFixed(2)} % line pixels`);
  // A renderer too slow to animate (CPU-drawn WebGL, e.g. Playwright's WebKit on Windows) settles on a still frame.
  const settled = (await state(page)).settled;
  if (settled) check(`too slow to animate here, so the scene settled on a still frame (${settled})`, a.equals(b));
  else check("the scene moves", !a.equals(b));
  // No false alarm where WebGL runs on a GPU (Chrome and Firefox here; Playwright's WebKit on Windows draws on the CPU).
  if (["chrome", "edge", "firefox", "pixel"].includes(name)) check("a GPU-backed browser keeps the scene moving", !settled, `settled: ${settled ?? "no"}`);

  // The page stays responsive with the scene on: the delay of a zero timeout, 60 samples on /work after the scene had
  // time to settle if it must (p95 under 40 ms; a frame at 30 fps is 33 ms).
  const busy = await context.newPage();
  await busy.goto(`${base}/work`);
  await busy.waitForTimeout(6_000);
  const lag = await busy.evaluate(async () => {
    const lags = [];
    for (let i = 0; i < 60; i++) {
      const t = performance.now();
      await new Promise((ok) => setTimeout(ok, 0));
      lags.push(performance.now() - t);
      await new Promise((ok) => setTimeout(ok, 20));
    }
    lags.sort((x, y) => x - y);
    return lags[56];
  });
  check("the page stays responsive with the scene on", lag < 40, `p95 timer delay ${lag.toFixed(1)} ms, settled: ${(await state(busy)).settled ?? "no"}`);
  await busy.close();
  await page.bringToFront();

  // Context loss (iOS Safari drops WebGL contexts under memory pressure): CSS fallback, then back on restore.
  await page.evaluate(() => {
    const c = document.querySelector("canvas[data-scene]");
    const gl = c.getContext("webgl2") ?? c.getContext("webgl");
    window.__lose = gl.getExtension("WEBGL_lose_context");
    window.__lose.loseContext();
  });
  check("a lost context falls back to the CSS background", await waitMode(page, "fallback", 5_000));
  await page.evaluate(() => window.__lose.restoreContext());
  // Back to animating, or to its still frame if the scene settled (it may settle while this test runs).
  const back = await page
    .waitForFunction(() => {
      const mode = document.querySelector("[data-scene-root]")?.getAttribute("data-scene-mode");
      return mode === "animate" || (mode === "still" && document.querySelector("canvas[data-scene]")?.dataset.settled);
    }, null, { timeout: 5_000 })
    .then(() => true, () => false);
  check("a restored context comes back", back, `mode ${(await state(page)).mode}, settled: ${(await state(page)).settled ?? "no"}`);

  // Rotation: the canvas follows the new viewport at the capped pixel ratio.
  const before = page.viewportSize();
  await page.setViewportSize({ width: before.height, height: before.width });
  await page.waitForTimeout(800);
  const r = await state(page);
  const want = Math.round(r.clientWidth * Math.min(r.dpr, r.coarse ? 1.25 : 1.5));
  check("the canvas follows a rotation", r.width === want && r.clientWidth === before.height, `canvas ${r.width} px for ${r.clientWidth} css px, want ${want}`);
  await page.setViewportSize(before);
  await page.close();

  // Client-side navigation: one background canvas all along, at most one knot.
  const nav = await context.newPage();
  await nav.goto(base);
  await waitMode(nav, "animate");
  const counts = [];
  const record = async (where) => {
    await nav.waitForTimeout(800);
    const x = await state(nav);
    counts.push(`${where}: ${x.count}/${x.knots}`);
    return x.count === 1 && x.knots <= 1 && x.isolated;
  };
  let navOk = await record("/");
  await nav.getByRole("link", { name: /start working/i }).first().click();
  await nav.waitForURL(/\/work/, { timeout: 15_000 });
  navOk = (await record("/work")) && navOk;
  await nav.getByRole("link", { name: /^request$/i }).first().click();
  await nav.waitForURL(/\/requester/, { timeout: 15_000 });
  navOk = (await record("/requester")) && navOk;
  await nav.getByRole("link", { name: /taskfiber/i }).first().click();
  await nav.waitForURL((u) => new URL(u).pathname === "/", { timeout: 15_000 });
  navOk = (await record("/")) && navOk;
  check("navigation keeps one background canvas, at most one knot, isolation", navOk, counts.join(", "));

  // Text straight on the moving scene, against its brightest part: 3:1 for the headline (large text), 4.5:1 for body
  // text (WCAG AA). The landing page's hero, and the worker page's intro (small muted text) at this profile's width.
  await nav.waitForTimeout(1_500);
  const readable = async (where, locator, need) => {
    const ratio = await textContrast(nav, decoder, locator);
    if (ratio === null) return check(`${where} found`, false);
    check(`text readable over the scene: ${where}`, ratio >= need, `contrast ${ratio.toFixed(2)}:1, need ${need}:1`);
  };
  await readable("landing h1", nav.locator("h1"), 3);
  await readable("landing paragraph", nav.locator("#hero p.text-base"), 4.5);
  await nav.goto(`${base}/work`);
  // The page shows the sign-in gate or, for a signed-in visitor, the intro: wait for whichever comes.
  await nav.getByPlaceholder("Display name").or(nav.getByText(/Two of them are hidden check items/)).first().waitFor({ timeout: 15_000 }).catch(() => undefined);
  if (await nav.getByPlaceholder("Display name").count()) {
    await nav.getByPlaceholder("Display name").fill(`Contrast ${Date.now() % 10_000}`);
    await nav.getByRole("button", { name: /continue/i }).click();
  }
  await nav.waitForTimeout(2_000);
  await readable("worker page intro", nav.getByText(/Two of them are hidden check items/), 4.5);
  await nav.close();

  // Reduced motion: one still frame.
  const calm = await newContext({ reducedMotion: "reduce" });
  const calmPage = await calm.newPage();
  await calmPage.goto(base);
  const still = await waitMode(calmPage, "still");
  await calmPage.addStyleTag({ content: SCENE_ONLY });
  await calmPage.waitForTimeout(300);
  const s1 = await calmPage.screenshot();
  await calmPage.waitForTimeout(700);
  const s2 = await calmPage.screenshot();
  const calmState = await state(calmPage);
  check("reduced motion: one still frame", still && s1.equals(s2), `mode ${calmState.mode}`);
  check("reduced motion: the knot is still too", calmState.knotMode === "still", `mode ${calmState.knotMode}`);
  await calm.close();

  // Phone width (390 px, or the profile's own): nothing scrolls sideways.
  const phone = isPhone ? context : await newContext({ viewport: { width: 390, height: 844 }, ...(name === "firefox" ? {} : { isMobile: true, hasTouch: true }) });
  const phonePage = await phone.newPage();
  for (const path of ["/", "/work", "/requester", "/developers", "/admin"]) {
    await phonePage.goto(`${base}${path}`);
    await phonePage.waitForTimeout(1_500);
    const [width, inner] = await phonePage.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    check(`${inner} px: ${path} does not scroll sideways`, width <= inner, `scrollWidth ${width}`);
  }
  await phonePage.close();
} finally {
  await browser.close();
}

// Without WebGL: the CSS fallback (Chrome: --disable-3d-apis; Firefox: webgl.disabled; WebKit has no switch).
if (name === "webkit" || name === "iphone") {
  console.log(`SKIP  [${name}] without WebGL (no switch in WebKit)`);
} else {
  const off = await openBrowser(name, { args: ["--disable-3d-apis"], firefoxUserPrefs: { "webgl.disabled": true } });
  try {
    const p = await off.context.newPage();
    await p.goto(base);
    check("without WebGL: the CSS fallback", await waitMode(p, "fallback", 10_000));
  } finally {
    await off.browser.close();
  }
}

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
