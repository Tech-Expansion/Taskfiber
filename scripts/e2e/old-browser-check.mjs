#!/usr/bin/env node
/**
 * Old-browser check: a browser without Atomics.waitAsync (Firefox before 145, Safari before 16.4) cannot run fiber-js
 * 0.10.1 (docs/LESSONS.md F8), so the worker must see a clear "update your browser" message instead of a node that
 * hangs. Simulated in the system's Chrome by deleting Atomics.waitAsync before the page's scripts run.
 *
 *   node scripts/e2e/old-browser-check.mjs [baseUrl]
 */
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const { browser, context } = await openBrowser("chrome");
await context.addInitScript(() => {
  delete Atomics.waitAsync;
});
const page = await context.newPage();
await page.goto(`${base}/work`);
await page.getByPlaceholder("Display name").fill(`Old browser ${Date.now() % 10_000}`);
await page.getByRole("button", { name: /continue/i }).click();
// The node card is in the header's node menu (since 2026-12-10).
await page.locator("[data-node-menu]").click();
const ok = await page
  .getByText("Update your browser to run a Fiber node: Chrome or Edge, Firefox 145+, or Safari 16.4+.")
  .waitFor({ timeout: 30_000 })
  .then(() => true, () => false);
const form = await page.getByPlaceholder("Node password").count();
console.log(ok && form === 0 ? "PASS  without Atomics.waitAsync: the 'update your browser' message, no node form" : `FAIL  message shown: ${ok}, node form shown: ${form > 0}`);
await browser.close();
process.exit(ok && form === 0 ? 0 : 1);
