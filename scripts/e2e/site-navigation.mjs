#!/usr/bin/env node
/**
 * Moving around the site, as a person would:
 * 1. One header on every page (landing, Work, Request, API, operator): the same three links, Work, Request and API,
 *    visible on the first screen on a phone too. A visitor with no node in this browser is not told "Node locked".
 * 2. The browser Fiber node keeps running: start it on /work, then follow the header's links, Back, the logo to the
 *    landing page and the footer's operator link, and check after each that the page was not reloaded and the header
 *    says the node runs.
 * Moves no money.
 *
 *   [BROWSER=chrome|edge|firefox|webkit|iphone|pixel] node scripts/e2e/site-navigation.mjs [baseUrl]
 *
 * Locally the node reaches "online" only with the local nodes running; "connecting" and "starting" count as running.
 */
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const { browser, context, name } = await openBrowser();
const page = await context.newPage();
const t0 = Date.now();
const step = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)} s] ${m}`);
const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
  step(`${ok ? "ok  " : "FAIL"} ${what}`);
};

const header = () => page.locator("header").first();
/** The header's node label, "(none)" when it shows no node, or null on a page without a header. */
async function nodeLabel() {
  await page.waitForTimeout(1_000);
  if ((await header().count()) === 0) return null;
  const text = await header().innerText();
  return /Node (online|connecting|starting|locked|in other tab|failed)/i.exec(text)?.[0] ?? "(none)";
}
/** The header's links that are visible inside the first screen. */
async function headerLinks() {
  if ((await header().count()) === 0) return [];
  return header().evaluate((h) =>
    [...h.querySelectorAll("a")]
      .filter((a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
      })
      .map((a) => a.textContent.trim()),
  );
}
/** A marker in the page's JS context: it survives client-side navigation and is gone after a full page load. */
const sameDocument = () => page.evaluate(() => window.__tfNavMark === true);

try {
  // 1. The same header everywhere, for a first-time visitor.
  for (const path of ["/", "/work", "/requester", "/developers", "/admin"]) {
    await page.goto(base + path);
    await page.waitForTimeout(1_500);
    const links = await headerLinks();
    const label = await nodeLabel();
    const same = ["Work", "Request", "API"].every((l) => links.some((t) => t.toLowerCase() === l.toLowerCase()));
    check(same && label === "(none)", `${name} ${path.padEnd(11)} header: ${links.join(", ") || "(no header)"}; node: ${label ?? "(no header)"}`);
  }

  // 2. The node keeps running.
  await page.goto(`${base}/work`);
  await page.getByPlaceholder("Display name").fill(`Nav check ${Date.now() % 10000}`);
  await page.getByRole("button", { name: /continue/i }).click();
  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await page.getByPlaceholder("Node password").isVisible())) await page.locator("[data-node-menu]").click();
  await page.getByPlaceholder("Node password").fill("taskfiber-nav-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-nav-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText(/Node (online|connecting)/i).filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  await page.evaluate(() => (window.__tfNavMark = true));
  step(`node started on /work (${await nodeLabel()})`);

  const link = (label) => () => header().getByRole("link", { name: label, exact: true }).click();
  const moves = [
    ["header: Request", link("Request")],
    ["header: API", link("API")],
    ["header: Work", link("Work")],
    ["browser Back", () => page.goBack()],
    ["header: TASKFIBER logo", () => header().getByRole("link", { name: /taskfiber/i }).first().click()],
    ["landing footer: Operator", () => page.getByRole("link", { name: "Operator", exact: true }).click()],
    ["header: Work", link("Work")],
  ];
  for (const [what, go] of moves) {
    const from = new URL(page.url()).pathname;
    await go();
    await page.waitForURL((u) => u.pathname !== from, { timeout: 15_000 }).catch(() => undefined);
    const label = await nodeLabel();
    const same = await sameDocument();
    const running = !!label && /online|connecting|starting/i.test(label);
    check(same && running, `${what.padEnd(25)} → ${new URL(page.url()).pathname.padEnd(12)} ${label ?? "(no header)"}${same ? "" : " (page reloaded)"}`);
  }

  // 3. The fullest header (signed in, a node) fits on narrow phones: every link and button inside the screen.
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(500);
    const outside = await header().evaluate((h) =>
      [...h.querySelectorAll("a, button, [role=status]")]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && (r.left < 0 || r.right > innerWidth);
        })
        .map((e) => (e.textContent || e.getAttribute("title") || "?").trim().slice(0, 16)),
    );
    const parts = await header().evaluate((h) => [...h.querySelectorAll("a, button, [role=status]")].filter((e) => e.getBoundingClientRect().width > 0).length);
    check(outside.length === 0 && parts >= 6, `header at ${width} px: ${parts} parts${outside.length ? `, cut off: ${outside.join(", ")}` : ", all inside"}`);
  }
} catch (e) {
  failures.push(String(e instanceof Error ? e.message : e));
  step(`ERROR: ${e instanceof Error ? e.message : e}`);
} finally {
  await browser.close();
}
console.log(failures.length ? `\nFAILED (${failures.length}):\n- ${failures.join("\n- ")}` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
