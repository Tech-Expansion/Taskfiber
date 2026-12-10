#!/usr/bin/env node
/**
 * Screenshots of the main pages for the test report and the submission: landing, admin overview, the demo requester's
 * project dashboard (needs DEMO_LOGIN=true and a seeded demo), and a mobile view of the landing page.
 *
 *   SHOTS_DIR=<dir> node scripts/e2e/screenshots.mjs [baseUrl]
 */
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const dir = process.env.SHOTS_DIR ?? ".";
// ADMIN_TOKEN from the environment (a hosted app: it is in deploy/app.env on the server), else from .env.local.
const env = Object.fromEntries(
  (existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "")
    .split(/\r?\n/)
    .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
if (process.env.ADMIN_TOKEN) env.ADMIN_TOKEN = process.env.ADMIN_TOKEN;

// CHROME_ARGS: one extra Chrome flag (see browser-requester-flow.mjs).
const browser = await chromium.launch({ channel: "chrome", headless: true, args: process.env.CHROME_ARGS ? [process.env.CHROME_ARGS] : [] });
const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await desktop.goto(base);
// Let the split-flap title settle.
await desktop.waitForTimeout(4500);
await desktop.screenshot({ path: `${dir}/shot-landing.png` });
await desktop.screenshot({ path: `${dir}/shot-landing-full.png`, fullPage: true });

if (env.ADMIN_TOKEN) {
  try {
    // The context's request client shares cookies with the page (and is not hit by dev-mode reloads). It resolves
    // names in Node, so CHROME_ARGS resolver rules do not apply to it.
    await desktop.context().request.post(`${base}/api/admin/session`, { data: { token: env.ADMIN_TOKEN } });
    await desktop.goto(`${base}/admin`);
    await desktop.getByText("Platform node").first().waitFor({ timeout: 20_000 }).catch(() => undefined);
    await desktop.waitForTimeout(1500);
    await desktop.screenshot({ path: `${dir}/shot-admin.png`, fullPage: true });
  } catch (e) {
    console.log(`admin screenshot skipped: ${String(e).split("\n")[0]}`);
  }
}

const demo = await desktop.goto(`${base}/api/demo/login`);
if (demo && demo.ok()) {
  await desktop.waitForURL("**/requester");
  const link = desktop.locator('a[href^="/requester/prj_"]').first();
  await link.waitFor({ timeout: 15_000 }).catch(() => undefined);
  if (await link.count()) {
    await link.click();
    await desktop.getByText("Results released").first().waitFor({ timeout: 20_000 }).catch(() => undefined);
    await desktop.waitForTimeout(2000);
    await desktop.screenshot({ path: `${dir}/shot-requester-dashboard.png`, fullPage: true });
  }
}

const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
await mobile.goto(base);
await mobile.waitForTimeout(2500);
await mobile.screenshot({ path: `${dir}/shot-landing-mobile.png` });
await browser.close();
console.log("screenshots written to", dir);
