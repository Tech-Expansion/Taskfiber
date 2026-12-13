#!/usr/bin/env node
/**
 * End to end in a real browser, on CKB testnet: a new worker opens /work in the system's Chrome, creates a browser
 * Fiber node, passes the qualification of a project, gets a reserve grant and the platform's channel (accepted by the
 * browser node), labels a batch, and is paid over Fiber into the browser node. The "worker" knows the gold answers by
 * reading the local database, or GOLD_JSON for a hosted app (test only), so it always passes.
 *
 *   [BROWSER=chrome|edge|firefox|webkit|iphone|pixel] node scripts/e2e/browser-worker-flow.mjs [--project <id>] [--cashout <ckt1 address>] [--headed] [baseUrl]
 *   GOLD_JSON=gold.json node scripts/e2e/browser-worker-flow.mjs https://<app hostname>
 *
 * With --cashout, the worker then closes the payout channel to that testnet address and the script waits until the
 * the closing transaction confirms (check the address in a CKB testnet explorer).
 *
 * Needs `npm run dev` (with .env.local: real payments, grant wallet), the local nodes running (scripts/local-nodes.mjs),
 * and an active project.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const headed = process.argv.includes("--headed");
const pi = process.argv.indexOf("--project");
/** With --project the flow starts on the project's own page, so an unlisted project (only its link opens it) works too. */
const projectId = pi > 0 ? process.argv[pi + 1] : null;
const ci = process.argv.indexOf("--cashout");
const cashoutTo = ci > 0 ? process.argv[ci + 1] : null;
const shots = process.env.SHOTS_DIR ?? ".";
/**
 * The test-only gold lookup: GOLD_JSON, a file of {itemId: answer} (hosted runs: dumped on the server, docs/DEPLOY.md
 * step 8), or else the app's local database (DATABASE_PATH from the environment or .env.local).
 */
function goldLookup() {
  if (process.env.GOLD_JSON) {
    const map = JSON.parse(readFileSync(process.env.GOLD_JSON, "utf8"));
    return (id) => map[id] ?? null;
  }
  const path =
    process.env.DATABASE_PATH ??
    (existsSync(".env.local") ? /^DATABASE_PATH=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1]?.trim() : undefined) ??
    "data/taskfiber.db";
  const db = new Database(path, { readonly: true, fileMustExist: true });
  return (id) => db.prepare("SELECT gold_answer FROM items WHERE id = ?").get(id)?.gold_answer ?? null;
}
const gold = goldLookup();

const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);

// BROWSER: chrome (default), edge, firefox, webkit, iphone or pixel (scripts/e2e/browsers.mjs). On the phone profiles
// the worker taps the answers instead of using the keyboard shortcuts.
const { browser, context, isPhone, name: browserName } = await openBrowser(undefined, { headed });
const page = await context.newPage();
step(`browser: ${browserName}`);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
// CONSOLE_LOG=<file>: every console line of the page (the browser node logs there), for debugging.
if (process.env.CONSOLE_LOG) page.on("console", (m) => appendFileSync(process.env.CONSOLE_LOG, `${new Date().toISOString()} ${m.type()} ${m.text().replace(/%c/g, "").slice(0, 400)}
`));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

async function shot(name) {
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

/** Answers every item the labeler shows: gold items right, others with "A" (or the first label). */
async function answerAll(labels) {
  for (let guard = 0; guard < 60; guard++) {
    // The labeler opens the instructions by themselves the first time on a project; close them so the keys reach it.
    if ((await page.getByRole("button", { name: "Start labelling" }).count()) > 0) await page.getByRole("button", { name: "Start labelling" }).click();
    const root = page.locator("[data-item-id]");
    const id = await root.getAttribute("data-item-id");
    const g = gold(id);
    if (isPhone) {
      const answer = g ?? labels[0];
      const button = labels[0] === "A" ? page.getByRole("button", { name: new RegExp(`^Response ${answer}`) }) : page.getByRole("button", { name: new RegExp(`^${answer}`, "i") });
      await button.first().tap();
    } else {
      const key = labels[0] === "A" ? g ?? "A" : String(labels.indexOf(g ?? labels[0]) + 1);
      await page.keyboard.press(key.toLowerCase());
    }
    await page.waitForTimeout(250);
    // count() first: isEnabled() would wait for a button that does not exist yet.
    const submit = page.getByRole("button", { name: /^submit (test|batch)/i });
    if ((await submit.count()) > 0 && (await submit.isEnabled())) {
      if (isPhone) {
        // The labeler keeps its controls at the bottom of a phone's screen: Submit must be on screen without scrolling,
        // so it is tapped where it is (locator.tap() would scroll it into view and hide a broken sticky bar).
        const box = await submit.boundingBox();
        const height = await page.evaluate(() => innerHeight);
        if (!box || box.y < 0 || box.y + box.height > height) throw new Error(`Submit is off screen on a phone (top ${box?.y}, screen ${height})`);
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      } else await submit.click();
      return;
    }
  }
  throw new Error("could not answer every item");
}

try {
  await page.goto(`${base}${projectId ? `/work/${projectId}` : "/work"}`);
  await page.getByPlaceholder("Display name").fill(`E2E worker ${Date.now() % 10000}`);
  await page.getByRole("button", { name: /continue/i }).click();
  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await page.getByPlaceholder("Node password").isVisible())) await page.locator("[data-node-menu]").click();
  await page.getByPlaceholder("Node password").fill("taskfiber-e2e-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-e2e-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  step("browser node online");

  const project = projectId
    ? await page.evaluate(async (id) => (await (await fetch(`/api/work/projects/${id}`)).json()).project, projectId)
    : (await page.evaluate(async () => (await (await fetch("/api/work/projects")).json()).projects)).find((p) => p.itemsForYou >= 5);
  if (!project) throw new Error("no active project with items");
  step(`project ${project.title} (${project.id}, ${project.currency ?? "CKB"})`);
  if (!projectId) {
    // Client-side navigation, as a person clicks: a full reload would stop the node until it is unlocked again.
    await page.locator(`a[href="/work/${project.id}"]`).first().click();
    await page.waitForURL(`**/work/${project.id}`);
  }
  await page.getByRole("button", { name: /start qualification/i }).click();
  await page.locator("[data-item-id]").waitFor();
  await answerAll(project.labelSet);
  await page.getByText("READY FOR A BATCH").waitFor({ timeout: 30_000 });
  step("qualified");
  await shot("e2e-1-qualified");

  // The payout channel panel folds to one line, "Open", once the channel is ready (components/work/worker-side.tsx).
  // It lives in the header's node menu (since 2026-12-10): open the menu to see it, then close it again.
  if ((await page.locator("[data-node-menu]").getAttribute("aria-expanded")) !== "true") await page.locator("[data-node-menu]").click();
  await page.locator(`[data-payout-channel=open][data-payout-currency=${project.currency ?? "CKB"}]`).first().waitFor({ timeout: 8 * 60_000 });
  step("payout channel ready (grant confirmed, channel opened by the platform, accepted by the browser node)");
  await shot("e2e-2-channel-ready");

  if ((await page.locator("[data-node-menu]").getAttribute("aria-expanded")) === "true") await page.locator("[data-node-menu]").click();
  await page.getByRole("button", { name: /get a batch|continue your batch/i }).click();
  await page.locator("[data-item-id]").waitFor();
  step("batch issued");
  await answerAll(project.labelSet);
  const submitted = Date.now(); // right after the click on "Submit batch"
  await page.getByText(/^PAID /).waitFor({ timeout: 5 * 60_000 });
  step(`batch paid to the browser node ${((Date.now() - submitted) / 1000).toFixed(1)} s after submit`);
  await shot("e2e-3-paid");

  if (cashoutTo) {
    await page.locator('a[href="/work"]').first().click();
    await page.getByPlaceholder("Your CKB testnet address (ckt1…)").fill(cashoutTo);
    page.on("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: /close channel & send to address/i }).click();
    await page.getByText(/Your channel is closing|No payout channel yet/).waitFor({ timeout: 120_000 });
    step(`cash-out started: channel closing to ${cashoutTo.slice(0, 16)}…`);
    await shot("e2e-4-cashout");
  }
} catch (e) {
  step(`FAILED: ${String(e).slice(0, 300)}`);
  await shot("e2e-failed");
  process.exitCode = 1;
} finally {
  if (errors.length) console.log("page errors:\n" + errors.slice(0, 10).join("\n"));
  await browser.close();
}
