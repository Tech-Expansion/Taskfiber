#!/usr/bin/env node
/**
 * Firefox check: fiber-js 0.10.1 cannot run in Firefox (no Atomics.waitAsync; docs/LESSONS.md F8), so a Firefox visitor
 * must see a clear message instead of a node that hangs. Uses Playwright's Firefox (`npx playwright-core install firefox`).
 *
 *   node scripts/e2e/browser-node-smoke-firefox.mjs [baseUrl]
 */
import { firefox } from "playwright-core";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const browser = await firefox.launch({ headless: true });
const page = await browser.newPage();
await page.goto(`${base}/work`);
await page.getByPlaceholder("Display name").fill(`Firefox ${Date.now() % 10000}`);
await page.getByRole("button", { name: /continue/i }).click();
const ok = await page
  .getByText("This browser cannot run a Fiber node yet")
  .waitFor({ timeout: 30_000 })
  .then(() => true, () => false);
console.log(ok ? "firefox: the 'switch browser' message is shown" : "firefox: message NOT shown");
await browser.close();
process.exitCode = ok ? 0 : 1;
