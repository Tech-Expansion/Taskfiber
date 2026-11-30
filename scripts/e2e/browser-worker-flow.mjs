#!/usr/bin/env node
/**
 * End to end in a real browser, on CKB testnet: a new worker opens /work in the system's Chrome, creates a browser
 * Fiber node, passes the qualification of a project, gets a reserve grant and the platform's channel (accepted by the
 * browser node), labels a batch, and is paid over Fiber into the browser node. The "worker" knows the gold answers by
 * reading the local database (test only), so it always passes.
 *
 *   node scripts/e2e/browser-worker-flow.mjs [--project <id>] [--headed] [baseUrl]
 *
 * Needs `npm run dev` (with .env.local: real payments, grant wallet), the spike nodes running, and an active project.
 */
import Database from "better-sqlite3";
import { chromium } from "playwright-core";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const headed = process.argv.includes("--headed");
const pi = process.argv.indexOf("--project");
const shots = process.env.SHOTS_DIR ?? ".";
const db = new Database(process.env.DATABASE_PATH ?? "data/taskfiber.db", { readonly: true, fileMustExist: true });
const gold = (id) => db.prepare("SELECT gold_answer FROM items WHERE id = ?").get(id)?.gold_answer ?? null;

const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);

const browser = await chromium.launch({ channel: "chrome", headless: !headed });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

async function shot(name) {
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

/** Answers every item the labeler shows: gold items right, others with "A" (or the first label). */
async function answerAll(labels) {
  for (let guard = 0; guard < 60; guard++) {
    const root = page.locator("[data-item-id]");
    const id = await root.getAttribute("data-item-id");
    const g = gold(id);
    const key = labels[0] === "A" ? g ?? "A" : String(labels.indexOf(g ?? labels[0]) + 1);
    await page.keyboard.press(key.toLowerCase());
    await page.waitForTimeout(250);
    // count() first: isEnabled() would wait for a button that does not exist yet.
    const submit = page.getByRole("button", { name: /^submit (test|batch)/i });
    if ((await submit.count()) > 0 && (await submit.isEnabled())) {
      await submit.click();
      return;
    }
  }
  throw new Error("could not answer every item");
}

try {
  await page.goto(`${base}/work`);
  await page.getByPlaceholder("Display name").fill(`E2E worker ${Date.now() % 10000}`);
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByPlaceholder("Node password").fill("taskfiber-e2e-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-e2e-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText("Node online").first().waitFor({ timeout: 120_000 });
  step("browser node online");

  const projects = await page.evaluate(async () => (await (await fetch("/api/work/projects")).json()).projects);
  const project = pi > 0 ? projects.find((p) => p.id === process.argv[pi + 1]) : projects.find((p) => p.itemsForYou >= 5);
  if (!project) throw new Error("no active project with items");
  step(`project ${project.title} (${project.id})`);
  // Client-side navigation, as a person clicks: a full reload would stop the node until it is unlocked again.
  await page.locator(`a[href="/work/${project.id}"]`).click();
  await page.waitForURL(`**/work/${project.id}`);
  await page.getByRole("button", { name: /start qualification/i }).click();
  await page.locator("[data-item-id]").waitFor();
  await answerAll(project.labelSet);
  await page.getByText("READY FOR A BATCH").waitFor({ timeout: 30_000 });
  step("qualified");
  await shot("e2e-1-qualified");

  await page.getByText("Ready for payouts").waitFor({ timeout: 15_000 });
  const ready = page.locator("text=Payout channel").locator("..").getByText("Ready", { exact: true });
  await ready.waitFor({ timeout: 8 * 60_000 });
  step("payout channel ready (grant confirmed, channel opened by the platform, accepted by the browser node)");
  await shot("e2e-2-channel-ready");

  await page.getByRole("button", { name: /get a batch|continue your batch/i }).click();
  await page.locator("[data-item-id]").waitFor();
  step("batch issued");
  await answerAll(project.labelSet);
  const submitted = Date.now(); // right after the click on "Submit batch"
  await page.getByText(/^PAID /).waitFor({ timeout: 5 * 60_000 });
  step(`batch paid to the browser node ${((Date.now() - submitted) / 1000).toFixed(1)} s after submit`);
  await shot("e2e-3-paid");
} catch (e) {
  step(`FAILED: ${String(e).slice(0, 300)}`);
  await shot("e2e-failed");
  process.exitCode = 1;
} finally {
  if (errors.length) console.log("page errors:\n" + errors.slice(0, 10).join("\n"));
  await browser.close();
}
