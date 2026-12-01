#!/usr/bin/env node
/**
 * Checks the 3D scene background (components/scene/scene-background.tsx) in the system's Chrome:
 * - the page stays cross-origin isolated (the browser Fiber node needs it) with the scene embedded;
 * - the scene is one credentialless iframe that never takes clicks (pointer-events: none);
 * - it survives client-side navigation from the landing page to /work (still one, still isolated);
 * - with reduced motion there is no scene;
 * - no page scrolls sideways at 390 px.
 *
 *   node scripts/e2e/scene-check.mjs [baseUrl]
 *
 * Prints one line per assertion; exits 1 if any fails. CHROME_ARGS: one extra Chrome flag (as the other E2E scripts).
 */
import { chromium } from "playwright-core";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: process.env.CHROME_ARGS ? [process.env.CHROME_ARGS] : [] });
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const scene = (page) =>
  page.evaluate(() => {
    const frames = [...document.querySelectorAll("iframe[data-scene]")];
    const f = frames[0];
    return {
      isolated: self.crossOriginIsolated,
      count: frames.length,
      credentialless: f ? f.credentialless === true : false,
      pointerEvents: f ? getComputedStyle(f).pointerEvents : null,
      tabIndex: f ? f.tabIndex : null,
    };
  });

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.waitForSelector("iframe[data-scene]", { state: "attached", timeout: 10_000 }).catch(() => undefined);
  const s = await scene(page);
  check("landing is cross-origin isolated", s.isolated);
  check("landing has exactly one scene iframe", s.count === 1, `found ${s.count}`);
  check("the scene iframe is credentialless", s.credentialless);
  check("the scene iframe takes no pointer events", s.pointerEvents === "none", `pointer-events: ${s.pointerEvents}`);
  check("the scene iframe is out of the tab order", s.tabIndex === -1, `tabIndex ${s.tabIndex}`);

  await page.getByRole("link", { name: /start working/i }).first().click();
  await page.waitForURL(/\/work/, { timeout: 15_000 });
  await page.waitForTimeout(1_000);
  const after = await scene(page);
  check("after client-side navigation to /work: still isolated", after.isolated);
  check("after client-side navigation to /work: still one scene iframe", after.count === 1, `found ${after.count}`);
  await ctx.close();

  // Spline blocked (ad blocker, venue filter, outage): Chrome fires `load` for its light-grey error page too, so the
  // frame fades in. Text that sits on the scene must stay readable: WCAG contrast of white text against the measured
  // background around it, at least 3:1 for the headline (large text) and 4.5:1 for the paragraph.
  const blocked = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await blocked.route(/my\.spline\.design/, (route) => route.abort());
  const bPage = await blocked.newPage();
  await bPage.goto(base);
  await bPage.waitForSelector("iframe[data-scene]", { state: "attached", timeout: 10_000 }).catch(() => undefined);
  await bPage.waitForTimeout(3_000);
  const decoder = await blocked.newPage();
  for (const [selector, need] of [["h1", 3], ["#hero p.text-base", 4.5]]) {
    const box = await bPage.locator(selector).first().boundingBox();
    if (!box) {
      check(`scene blocked: ${selector} found`, false);
      continue;
    }
    const png = await bPage.screenshot({ clip: box, path: process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/scene-blocked-${selector.replace(/\W+/g, "_")}.png` : undefined });
    const ratio = await decoder.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      let sum = 0;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const L = 0.2126 * lin(d[i] / 255) + 0.7152 * lin(d[i + 1] / 255) + 0.0722 * lin(d[i + 2] / 255);
        // Glyph pixels are near white (L ~ 1); everything else, anti-aliased edges included, counts as background.
        if (L < 0.9) {
          sum += L;
          n++;
        }
      }
      const bg = n ? sum / n : 1;
      return 1.05 / (bg + 0.05);
    }, png.toString("base64"));
    check(`scene blocked: white text readable in ${selector}`, ratio >= need, `contrast ${ratio.toFixed(2)}:1, need ${need}:1`);
  }
  await blocked.close();

  const calm = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const calmPage = await calm.newPage();
  await calmPage.goto(base);
  await calmPage.waitForTimeout(2_000);
  const c = await scene(calmPage);
  check("reduced motion: no scene iframe", c.count === 0, `found ${c.count}`);
  await calm.close();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phonePage = await phone.newPage();
  for (const path of ["/", "/work", "/requester", "/admin"]) {
    await phonePage.goto(`${base}${path}`);
    await phonePage.waitForTimeout(1_500);
    const width = await phonePage.evaluate(() => document.documentElement.scrollWidth);
    check(`390 px: ${path} does not scroll sideways`, width <= 390, `scrollWidth ${width}`);
  }
  await phone.close();
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
