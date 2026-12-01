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
