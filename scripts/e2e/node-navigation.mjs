#!/usr/bin/env node
/**
 * The browser Fiber node keeps running while the visitor moves around the site: start it on /work, then follow the
 * links a person would (the header's pages, Back, the logo to the landing page, the operator page) and check, after
 * each, that the page was not reloaded and the header does not say "Node locked". Moves no money.
 *
 *   [BROWSER=chrome|edge|firefox|webkit|iphone|pixel] node scripts/e2e/node-navigation.mjs [baseUrl]
 *
 * Locally the node reaches "online" only with the spike nodes running; "connecting" and "starting" count as running.
 */
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const { browser, context, name, isPhone } = await openBrowser();
const page = await context.newPage();
const t0 = Date.now();
const step = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)} s] ${m}`);
const failures = [];

/** The header's node label, or null on a page without the app header (the landing page). */
async function nodeLabel() {
  await page.waitForTimeout(1_000);
  const header = page.locator("header").first();
  if ((await header.count()) === 0) return null;
  const text = await header.innerText();
  return /Node (online|connecting|starting|locked|in other tab|failed)/i.exec(text)?.[0] ?? "(no node label)";
}
/** A marker in the page's JS context: it survives client-side navigation and is gone after a full page load. */
const sameDocument = () => page.evaluate(() => window.__tfNavMark === true);

try {
  await page.goto(`${base}/work`);
  await page.getByPlaceholder("Display name").fill(`Nav check ${Date.now() % 10000}`);
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByPlaceholder("Node password").fill("taskfiber-nav-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-nav-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText(/Node (online|connecting)/i).filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  await page.evaluate(() => (window.__tfNavMark = true));
  step(`${name}: node started on /work (${await nodeLabel()})`);

  const header = () => page.locator("header").first();
  const moves = [
    ["header: Request", () => header().getByRole("link", { name: "Request", exact: true }).click()],
    ...(isPhone ? [] : [["header: API", () => header().getByRole("link", { name: "API", exact: true }).click()]]),
    ["header: Work", () => header().getByRole("link", { name: "Work", exact: true }).click()],
    ["browser Back", () => page.goBack()],
    ["header: TASKFIBER logo", () => header().getByRole("link", { name: /taskfiber/i }).first().click()],
    ["landing: Work", () => page.getByRole("link", { name: "Work", exact: true }).first().click()],
    ...(isPhone ? [] : [["header: Admin", () => header().getByRole("link", { name: "Admin", exact: true }).click()]]),
    ["back to Request", () => page.getByRole("link", { name: /taskfiber/i }).first().click().then(() => page.getByRole("link", { name: "Request", exact: true }).first().click())],
  ];
  for (const [what, go] of moves) {
    const from = new URL(page.url()).pathname;
    await go();
    await page.waitForURL((u) => u.pathname !== from, { timeout: 15_000 }).catch(() => undefined);
    const label = await nodeLabel();
    const same = await sameDocument();
    const running = label === null || /online|connecting|starting/i.test(label);
    const ok = same && running;
    if (!ok) failures.push(`${what}: ${label ?? "no app header"}${same ? "" : ", page reloaded"}`);
    step(`${ok ? "ok  " : "FAIL"} ${what.padEnd(24)} → ${new URL(page.url()).pathname.padEnd(12)} ${label ?? "(no app header)"}${same ? "" : " (page reloaded)"}`);
  }
} catch (e) {
  failures.push(String(e instanceof Error ? e.message : e));
  step(`ERROR: ${e instanceof Error ? e.message : e}`);
} finally {
  await browser.close();
}
console.log(failures.length ? `\nFAILED (${failures.length}):\n- ${failures.join("\n- ")}` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
