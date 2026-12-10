#!/usr/bin/env node
/**
 * The whole demo story, end to end on CKB testnet, in two real browser contexts (the system's Chrome, or the engine BROWSER names):
 *   1. a requester creates a project from a sample, starts a browser Fiber node and funds the project from it;
 *   2. a worker (second browser) starts a node, qualifies, gets the payout channel, labels a batch and is paid;
 *   3. simulated workers (3 careful, 1 random clicker) work the project (scripts/simulate-workers.ts);
 *   4. the requester downloads the released results (CSV);
 *   5. the requester closes the project and the unspent budget is refunded to the browser node.
 * Prints one timing line per step and a JSON summary. Needs the app on baseUrl and the local nodes.
 *
 *   [BROWSER=chrome|edge|firefox|webkit] node scripts/e2e/full-demo.mjs [--sample pairwise|pets] [--price 0.2] [baseUrl]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { openBrowser } from "./browsers.mjs";

const arg = (n, d) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d);
const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const sample = arg("sample", "pets");
const price = arg("price", "0.2");
const shots = process.env.SHOTS_DIR ?? ".";
/** DATABASE_PATH from the environment or .env.local (the gold lookup reads the app's database; local runs only). */
const envDatabasePath = () =>
  process.env.DATABASE_PATH ??
  (existsSync(".env.local") ? /^DATABASE_PATH=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1]?.trim() : undefined) ??
  "data/taskfiber.db";
const db = new Database(envDatabasePath(), { readonly: true, fileMustExist: true });
const gold = (id) => db.prepare("SELECT gold_answer FROM items WHERE id = ?").get(id)?.gold_answer ?? null;

const t0 = Date.now();
const timings = {};
const step = (name, msg) => {
  timings[name] = Math.round((Date.now() - t0) / 100) / 10;
  console.log(`[${timings[name].toFixed(1).padStart(6)} s] ${msg}`);
};

// BROWSER: chrome (default), edge, firefox or webkit (scripts/e2e/browsers.mjs); both people use the same engine.
const { browser, context: reqCtx, newContext } = await openBrowser(undefined, { headed: process.argv.includes("--headed"), context: { viewport: { width: 1400, height: 1000 } } });
const wrkCtx = await newContext({ viewport: { width: 1400, height: 900 } });
const req = await reqCtx.newPage();
const wrk = await wrkCtx.newPage();
req.on("dialog", (d) => void d.accept());
const errors = [];
for (const p of [req, wrk]) p.on("pageerror", (e) => errors.push(String(e)));

async function startNode(page) {
  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await page.getByPlaceholder("Node password").isVisible())) await page.locator("[data-node-menu]").click();
  await page.getByPlaceholder("Node password").fill("taskfiber-demo-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-demo-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
}

async function answerAll(page, labels) {
  for (let guard = 0; guard < 60; guard++) {
    // The labeler opens the instructions by themselves the first time on a project; close them so the keys reach it.
    if ((await page.getByRole("button", { name: "Start labelling" }).count()) > 0) await page.getByRole("button", { name: "Start labelling" }).click();
    const id = await page.locator("[data-item-id]").getAttribute("data-item-id");
    const g = gold(id);
    const key = labels[0] === "A" ? g ?? "A" : String(labels.indexOf(g ?? labels[0]) + 1);
    await page.keyboard.press(key.toLowerCase());
    await page.waitForTimeout(200);
    const submit = page.getByRole("button", { name: /^submit (test|batch)/i });
    if ((await submit.count()) > 0 && (await submit.isEnabled())) return submit.click();
  }
  throw new Error("could not answer every item");
}

let projectId = null;
let summary = {};
try {
  // 1. Requester: project from a sample, browser node, funding.
  await req.goto(`${base}/requester`);
  await req.getByPlaceholder("Display name").fill(`Demo lab ${Date.now() % 10000}`);
  await req.getByRole("button", { name: /continue/i }).click();
  await req.getByRole("link", { name: /new project/i }).first().click();
  if (sample === "pets") await req.getByRole("button", { name: /image classification/i }).click();
  await req.getByRole("button", { name: /use the sample dataset/i }).click();
  await req.getByText(/Sample dataset:/).waitFor();
  await req.locator("input[inputmode=decimal]").fill(price);
  await req.getByRole("button", { name: /create project/i }).click();
  // New project asks for a confirmation with the total before it creates anything.
  await req.getByRole("button", { name: /confirm and create/i }).click();
  await req.waitForURL(/\/requester\/prj_/);
  projectId = req.url().split("/").pop();
  await startNode(req);
  step("requesterNode", `project ${projectId}; requester's browser node online`);
  await req.getByRole("button", { name: /fund from my fiber node/i }).click();
  await req.getByText("Live", { exact: true }).waitFor({ timeout: 10 * 60_000 });
  step("funded", "funded from the requester's browser node (grant, channel, Fiber payment)");

  // 2. Worker: node, qualification, channel, batch, payout.
  await wrk.goto(`${base}/work`);
  await wrk.getByPlaceholder("Display name").fill(`Demo worker ${Date.now() % 10000}`);
  await wrk.getByRole("button", { name: /continue/i }).click();
  await startNode(wrk);
  const project = (await wrk.evaluate(async () => (await (await fetch("/api/work/projects")).json()).projects)).find((p) => p.id === projectId);
  await wrk.locator(`a[href="/work/${projectId}"]`).first().click();
  await wrk.getByRole("button", { name: /start qualification/i }).click();
  await wrk.locator("[data-item-id]").waitFor();
  await answerAll(wrk, project.labelSet);
  await wrk.getByText("READY FOR A BATCH").waitFor({ timeout: 30_000 });
  step("qualified", "worker qualified in the browser");
  await wrk.locator("[data-payout-channel=open]").first().waitFor({ timeout: 8 * 60_000 });
  step("channel", "worker's payout channel ready (grant + platform channel accepted by the browser node)");
  await wrk.getByRole("button", { name: /get a batch|continue your batch/i }).click();
  await wrk.locator("[data-item-id]").waitFor();
  await answerAll(wrk, project.labelSet);
  const submitted = Date.now(); // answerAll returns right after clicking "Submit batch"
  await wrk.getByText(/^PAID /).waitFor({ timeout: 5 * 60_000 });
  summary.workerPaidSecondsAfterSubmit = Math.round((Date.now() - submitted) / 100) / 10;
  step("workerPaid", `worker paid into the browser node ${summary.workerPaidSecondsAfterSubmit} s after submit`);
  await wrk.screenshot({ path: `${shots}/demo-worker-paid.png`, fullPage: true });

  // 3. Simulated workers, including the random clicker.
  const sim = execFileSync("npx", ["tsx", "scripts/simulate-workers.ts", "--project", projectId, "--batches", "2"], { encoding: "utf8", shell: true });
  summary.simulator = sim.split("\n").filter((l) => /batch of|qualification/.test(l)).map((l) => l.trim());
  summary.clickerBlocked = /random clicker 1: batch of \d+ failed .*BLOCKED/.test(sim) || /random clicker 1: qualification \d+\/10 failed/.test(sim);
  step("simulated", `simulated workers done; random clicker ${summary.clickerBlocked ? "blocked" : "not blocked this run"}`);

  // 4. Released results (CSV).
  await req.reload();
  // The project page is in tabs: details, the node, top-up and closing are under Settings.
  await req.getByRole("tab", { name: /^Settings/ }).click();
  await startNodeIfLocked(req);
  const csv = await req.evaluate(async (id) => (await fetch(`/api/projects/${id}/results?format=csv`)).text(), projectId);
  summary.releasedRows = csv.trim().split("\n").length - 1;
  step("results", `${summary.releasedRows} released results downloaded (CSV)`);
  await req.screenshot({ path: `${shots}/demo-requester-dashboard.png`, fullPage: true });

  // 5. Close and refund to the requester's browser node.
  await req.getByRole("button", { name: /close project/i }).click();
  await req.getByText(/Refund .* paid/).waitFor({ timeout: 5 * 60_000 });
  step("refunded", "project closed; unspent budget refunded to the requester's browser node over Fiber");
} catch (e) {
  step("failed", `FAILED: ${String(e).slice(0, 300)}`);
  await req.screenshot({ path: `${shots}/demo-failed-requester.png`, fullPage: true }).catch(() => undefined);
  await wrk.screenshot({ path: `${shots}/demo-failed-worker.png`, fullPage: true }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  console.log(JSON.stringify({ projectId, sample, timings, ...summary, pageErrors: errors.slice(0, 5) }));
  await browser.close();
}

/** After a reload the requester's node is locked: unlock it (the refund is paid to it). */
async function startNodeIfLocked(page) {
  const unlock = page.getByRole("button", { name: /unlock & start node/i });
  await page.waitForTimeout(1500);
  // The unlock form is in the header's node menu: open it unless the node already runs.
  if ((await page.getByText("Node online").filter({ visible: true }).count()) === 0 && (await unlock.count()) === 0) await page.locator("[data-node-menu]").click();
  if (await unlock.count()) {
    // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
    if (!(await page.getByPlaceholder("Node password").isVisible())) await page.locator("[data-node-menu]").click();
    await page.getByPlaceholder("Node password").fill("taskfiber-demo-pass");
    await unlock.click();
    await page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  }
}
