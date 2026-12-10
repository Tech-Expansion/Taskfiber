#!/usr/bin/env node
/**
 * An AI model as a worker, end to end on CKB testnet: the model picks a project by itself, takes the qualification,
 * labels batches and is paid over Fiber into a browser node, exactly as a person would through the site. It answers
 * from what the page shows (the item, the project's instructions); it never sees an answer. Only after the run, the
 * report reads the local database to say how many of its answers were right.
 *
 * The model runs locally through Ollama (https://ollama.com), free: `ollama pull gemma3:4b` (scripts/e2e/ai-model.mjs).
 * ai-worker-api.mjs does the same through the API, with its own fnn node.
 *
 *   node scripts/e2e/ai-worker.mjs [--model gemma3:4b] [--batches 2] [--project <id>] [--headed] [baseUrl]
 *
 * Needs `npm run dev` with real payments (.env.local), the platform's fnn node, active projects, and Ollama running
 * (OLLAMA_URL, default http://127.0.0.1:11434).
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aiModel, checkOllama, printReport } from "./ai-model.mjs";
import { openBrowser } from "./browsers.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const model = arg("model", "gemma3:4b");
const batches = Number(arg("batches", "2"));
const onlyProject = arg("project", null);
const ollama = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";

const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);

/* ------------------------------------------------------------------------------------------------ The site */

await checkOllama(ollama, model);

const { browser, context } = await openBrowser(undefined, { headed: process.argv.includes("--headed") });
const page = await context.newPage();
/** An item's image as base64, fetched with the browser's session as the page would. */
const fetchImage = async (path) => {
  const res = await context.request.get(new URL(path, base).href);
  if (!res.ok()) throw new Error(`image ${path}: HTTP ${res.status()}`);
  return (await res.body()).toString("base64");
};
const { label, pickProject } = aiModel({ model, ollama, fetchImage });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));

// What the page receives from the API: items (to show the model what a person sees) and submit results (for the log).
const items = new Map();
const results = [];
function collect(v) {
  if (Array.isArray(v)) v.forEach(collect);
  else if (v && typeof v === "object") {
    if (typeof v.id === "string" && v.payload && typeof v.payload === "object") items.set(v.id, v);
    else Object.values(v).forEach(collect);
  }
}
page.on("response", async (res) => {
  if (!res.url().includes("/api/work/") || res.request().method() === "OPTIONS") return;
  try {
    const json = await res.json();
    collect(json);
    if (/\/submit$/.test(new URL(res.url()).pathname)) results.push(json);
  } catch {
    // Not JSON: nothing to keep.
  }
});

async function itemShown(id) {
  for (let i = 0; i < 50 && !items.has(id); i++) await page.waitForTimeout(100);
  const item = items.get(id);
  if (!item) throw new Error(`item ${id} is shown but its content never arrived`);
  return item;
}

/** Labels every item the labeler shows, one by one with the keyboard shortcuts, then submits. */
async function labelAll(project) {
  const answered = new Map();
  const submit = page.getByRole("button", { name: /^submit (test|batch)/i });
  for (let guard = 0; guard < 100; guard++) {
    // The labeler opens the instructions by themselves the first time on a project; close them so the keys reach it.
    if ((await page.getByRole("button", { name: "Start labelling" }).count()) > 0) await page.getByRole("button", { name: "Start labelling" }).click();
    const id = await page.locator("[data-item-id]").getAttribute("data-item-id");
    if (answered.has(id)) {
      if ((await submit.count()) > 0 && (await submit.isEnabled())) {
        await submit.click();
        return answered;
      }
      await page.waitForTimeout(200);
      continue;
    }
    const started = Date.now();
    const { value, clean } = await label(project, await itemShown(id));
    answered.set(id, { value, clean, ms: Date.now() - started });
    const key = project.taskType === "pairwise" ? value.toLowerCase() : String(project.labelSet.indexOf(value) + 1);
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
  }
  throw new Error("could not label every item");
}

const log = [];
let accountId = null;
let channelReady = false;
try {
  await page.goto(`${base}/work`);
  await page.getByPlaceholder("Display name").fill(`AI worker · ${model}`);
  await page.getByRole("button", { name: /continue/i }).click();
  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await page.getByPlaceholder("Node password").isVisible())) await page.locator("[data-node-menu]").click();
  await page.getByPlaceholder("Node password").fill("ai-worker-test-pass");
  await page.getByPlaceholder("Repeat password").fill("ai-worker-test-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  step(`browser Fiber node online; model ${model}`);
  accountId = (await page.evaluate(async () => (await (await fetch("/api/session")).json()).account?.id)) ?? null;

  // The model picks a project and works there; when it fails a qualification or a project has no work left for it, it
  // goes back to the list (the header's Work link: the node keeps running) and picks again, until it has done
  // `batches` batches or no project is left.
  const done = new Set();
  let current = null;
  let n = 0;
  while (n < batches) {
    if (!current) {
      if (!/\/work$/.test(page.url())) {
        await page.locator('a[href="/work"]').first().click();
        await page.waitForURL(/\/work$/);
      }
      const projects = (await page.evaluate(async () => (await (await fetch("/api/work/projects")).json()).projects)).filter(
        (p) => !done.has(p.id) && p.itemsForYou > 0 && (p.standing.status === "none" || p.standing.status === "active") && (!onlyProject || p.id === onlyProject),
      );
      if (projects.length === 0) {
        step("no project left with work for this worker");
        break;
      }
      const project = await pickProject(projects);
      step(`the model picked "${project.title}" (${project.taskType}, ${Number(BigInt(project.price)) / 1e8} CKB an item, ${project.itemsForYou} items${project.standing.status === "active" ? ", already qualified" : ""})`);
      await page.locator(`a[href="/work/${project.id}"]`).first().click();
      await page.waitForURL(`**/work/${project.id}`);
      if (project.standing.status === "none") {
        const sensitive = page.getByText("may contain sensitive content");
        if ((await sensitive.count()) > 0) await sensitive.click();
        await page.getByRole("button", { name: /start qualification/i }).click();
        await page.locator("[data-item-id]").waitFor();
        const answers = await labelAll(project);
        log.push({ kind: "qualification", project, answers });
        await page.getByText(/READY FOR A BATCH|Not qualified/).first().waitFor({ timeout: 30_000 });
        const r = results.at(-1)?.result ?? results.at(-1);
        if ((await page.getByText("READY FOR A BATCH").count()) === 0) {
          step(`not qualified: ${r?.correct ?? "?"}/${r?.total ?? 10}; back to the project list`);
          done.add(project.id);
          continue;
        }
        step(`qualified: ${r?.correct ?? "?"}/${r?.total ?? 10}, ${r?.tier ?? "?"} trust`);
      } else await page.getByText("READY FOR A BATCH").waitFor({ timeout: 30_000 });
      current = project;
      if (!channelReady) {
        await page.locator("[data-payout-channel=open]").first().waitFor({ timeout: 8 * 60_000 });
        step("payout channel ready (grant confirmed, channel opened by the platform, accepted by the browser node)");
        channelReady = true;
      }
    }

    await page.getByRole("button", { name: /get a batch|continue your batch|next batch/i }).first().click();
    const refusal = page.getByText(/no items left|cannot give you more batches|budget is used up|per worker/i);
    await Promise.race([page.locator("[data-item-id]").waitFor(), refusal.first().waitFor()]);
    if ((await page.locator("[data-item-id]").count()) === 0) {
      step(`no batch on "${current.title}": ${await refusal.first().textContent()}; back to the project list`);
      done.add(current.id);
      current = null;
      continue;
    }
    n++;
    const answers = await labelAll(current);
    const submitted = Date.now();
    log.push({ kind: `batch ${n}`, project: current, answers });
    await page.getByText(/^PAID |NOT PAID/).first().waitFor({ timeout: 5 * 60_000 });
    const r = results.at(-1)?.result ?? results.at(-1);
    if (await page.getByText("NOT PAID").count()) {
      step(`batch ${n} NOT PAID: checks ${r?.goldCorrect}/${r?.goldTotal}, accuracy ${r?.accuracy}`);
      if (r?.blocked) {
        done.add(current.id);
        current = null;
      }
    } else {
      step(`batch ${n} (${answers.size} items) PAID over Fiber ${((Date.now() - submitted) / 1000).toFixed(1)} s after submit: checks ${r?.goldCorrect}/${r?.goldTotal}, accuracy ${Math.round((r?.accuracy ?? 0) * 100)}%, ${r?.tier} trust`);
    }
  }
  const earnings = await page.evaluate(async () => (await (await fetch("/api/me/earnings")).json()));
  step(`paid to the AI worker's browser node: ${Number(BigInt(earnings.earnings?.paid ?? earnings.paid ?? 0)) / 1e8} CKB`);
} catch (e) {
  step(`FAILED: ${String(e).slice(0, 300)}`);
  // Outside the project: a file written inside it while `next dev` runs reloads the page (docs/LESSONS.md N7).
  await page.screenshot({ path: join(process.env.SHOTS_DIR ?? tmpdir(), "ai-worker-failed.png"), fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  if (errors.length) console.log("page errors:\n" + errors.slice(0, 5).join("\n"));
  await browser.close();
  printReport(log, model, accountId);
}
