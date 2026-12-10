#!/usr/bin/env node
/**
 * Records a reference demo video of the real product on CKB testnet, as a base for the submission video. Three browser contexts, each recorded by Playwright: a requester, a worker and the operator.
 * Captions are drawn on the page; the waits on the chain are cut with the ffmpeg that Playwright installs; the parts are
 * joined in story order in Chrome (stitch-videos.mjs: that ffmpeg has no concat) and re-encoded once.
 *
 *   ADMIN_TOKEN=… OUT=<dir> node scripts/e2e/record-demo.mjs [baseUrl]   (local app: gold answers from its database)
 *
 * The project is unlisted (it shows that field, and keeps the judges' task list clean) and is closed and refunded at
 * the end. GOLD_JSON: the test-only gold lookup, as for browser-worker-flow.mjs (docs/DEPLOY.md step 8).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { chromium } from "playwright-core";
import { stitch } from "./stitch-videos.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const out = process.env.OUT ?? "demo-video";
mkdirSync(out, { recursive: true });
/**
 * The test-only gold lookup: the local app's database, read when an item is shown (the project is created during the
 * recording), or GOLD_JSON for a hosted app (dump it after the project exists; docs/DEPLOY.md step 8).
 */
const goldOf = (() => {
  if (process.env.GOLD_JSON) {
    const map = JSON.parse(readFileSync(process.env.GOLD_JSON, "utf8"));
    return (id) => map[id] ?? null;
  }
  const path = process.env.DATABASE_PATH ?? /^DATABASE_PATH=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1]?.trim();
  const db = new Database(path, { readonly: true, fileMustExist: true });
  return (id) => db.prepare("SELECT gold_answer FROM items WHERE id = ?").get(id)?.gold_answer ?? null;
})();
const SIZE = { width: 1280, height: 720 };
const t0 = Date.now();
const marks = []; // [part, kind ("keep" | "cut"), startMs, endMs]
const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s] ${m}`);

const browser = await chromium.launch({ channel: "chrome", headless: true });
async function part(name) {
  const dir = join(out, `raw-${name}`);
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir, size: SIZE } });
  const page = await context.newPage();
  page.on("dialog", (d) => void d.accept());
  const start = Date.now();
  return { name, context, page, dir, start, at: () => Date.now() - start };
}

/** A caption bar at the bottom of the page (re-added after a full load). */
async function caption(p, text) {
  await p.page.evaluate((t) => {
    let el = document.getElementById("tf-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "tf-caption";
      el.style.cssText =
        "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99999;max-width:86%;padding:10px 18px;border-radius:12px;background:rgba(3,4,12,.86);border:1px solid rgba(248,113,113,.6);color:#fff;font:600 18px/1.35 system-ui,sans-serif;text-align:center;text-shadow:none;box-shadow:0 0 24px rgba(239,68,68,.35);pointer-events:none";
      document.body.append(el);
    }
    el.textContent = t;
  }, text);
}

/** Keeps the time from `from` to now in the final video (the parts not marked are cut). */
const keep = (p, from) => marks.push([p.name, from, p.at()]);
const pause = (p, ms) => p.page.waitForTimeout(ms);

try {
  // 1. Requester: landing, new project with its details, funding.
  const req = await part("requester");
  let k = req.at();
  await req.page.goto(base);
  await pause(req, 1500);
  await caption(req, "TaskFiber: AI data work, paid per verified batch over Fiber (CKB testnet)");
  await pause(req, 6000);
  await req.page.evaluate(() => scrollTo({ top: document.getElementById("flow")?.offsetTop ?? 900, behavior: "smooth" }));
  await caption(req, "Requesters fund once; workers are paid in seconds after hidden checks; results are released after payment");
  await pause(req, 6000);
  await req.page.goto(`${base}/requester`);
  await caption(req, "A requester (an AI team) signs in with a display name");
  await req.page.getByPlaceholder("Display name").fill("Open Lab");
  await pause(req, 1200);
  await req.page.getByRole("button", { name: /continue/i }).click();
  await req.page.getByRole("link", { name: /new project/i }).first().click();
  await caption(req, "New project: pairwise rating of chatbot answers, 0.2 CKB per label");
  await pause(req, 1500);
  await req.page.getByPlaceholder("e.g. Rate assistant answers").fill("Rate chatbot answers (demo)");
  await req.page.locator("input[inputmode=decimal]").fill("0.2");
  await req.page.getByRole("button", { name: /use the sample dataset/i }).click();
  await req.page.getByText(/Sample dataset:/).waitFor();
  await caption(req, "The sample dataset: 70 items, plus 42 gold items whose answers stay on the server");
  await pause(req, 2500);
  await req.page.getByText("About the project").scrollIntoViewIfNeeded();
  await caption(req, "Details workers see, as on other work platforms: summary, category, organisation, contact");
  await req.page.getByPlaceholder("e.g. Pick the more helpful of two chatbot answers").fill("Pick the more helpful of two chatbot answers");
  await req.page.getByLabel("Category").selectOption("ai-evaluation");
  await req.page.getByPlaceholder("Your company or team").fill("Open Lab");
  await req.page.getByPlaceholder("e.g. @openlab or team@example.com").fill("@openlab");
  await pause(req, 1500);
  await req.page.getByText("Workers, quality and limits").click();
  await req.page.getByText("Workers, quality and limits").scrollIntoViewIfNeeded();
  await caption(req, "Rules the server enforces: pass mark, accuracy, time per batch, batches per worker, close date, visibility");
  await req.page.getByPlaceholder("e.g. English").fill("English");
  await req.page.getByPlaceholder("No limit").fill("3");
  await req.page.getByRole("radio", { name: /unlisted/i }).check();
  await pause(req, 3000);
  await caption(req, "The budget estimate: labels x price, plus gold overhead and the 12% fee");
  await req.page.getByRole("button", { name: /create project/i }).scrollIntoViewIfNeeded();
  await pause(req, 2500);
  await req.page.getByRole("button", { name: /create project/i }).click();
  // New project asks for a confirmation with the total before it creates anything.
  await req.page.getByRole("button", { name: /confirm and create/i }).click();
  await req.page.waitForURL(/\/requester\/prj_/);
  const projectId = req.page.url().split("/").pop();
  log(`project ${projectId}`);
  await caption(req, "The requester starts a Fiber node in this browser tab: its key never leaves the browser");
  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await req.page.getByPlaceholder("Node password").isVisible())) await req.page.locator("[data-node-menu]").click();
  await req.page.getByPlaceholder("Node password").fill("taskfiber-demo-pass");
  await req.page.getByPlaceholder("Repeat password").fill("taskfiber-demo-pass");
  await req.page.getByRole("button", { name: /create & start node/i }).click();
  await req.page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  await caption(req, "Fund once over Fiber: a testnet grant for the channel reserve, a channel, then the payment");
  await pause(req, 1500);
  await req.page.getByRole("button", { name: /fund from my fiber node/i }).click();
  await pause(req, 6000);
  keep(req, k);
  await req.page.getByText("Live", { exact: true }).waitFor({ timeout: 10 * 60_000 }); // cut: the channel wait
  k = req.at();
  await caption(req, "Funded over Fiber: the project is Live");
  await pause(req, 4000);
  keep(req, k);
  log("funded");

  // 2. Worker: qualification, payout channel, a batch, paid.
  const wrk = await part("worker");
  k = wrk.at();
  await wrk.page.goto(`${base}/work/${projectId}`);
  await caption(wrk, "A worker anywhere opens the project link (unlisted projects are not in the public list)");
  await wrk.page.getByPlaceholder("Display name").fill("Linh");
  await pause(wrk, 1200);
  await wrk.page.getByRole("button", { name: /continue/i }).click();
  await caption(wrk, "The worker's own Fiber node starts in the browser: TaskFiber never holds worker pay");
  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await wrk.page.getByPlaceholder("Node password").isVisible())) await wrk.page.locator("[data-node-menu]").click();
  await wrk.page.getByPlaceholder("Node password").fill("taskfiber-demo-pass");
  await wrk.page.getByPlaceholder("Repeat password").fill("taskfiber-demo-pass");
  await wrk.page.getByRole("button", { name: /create & start node/i }).click();
  await wrk.page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  await wrk.page.getByText("About this project").scrollIntoViewIfNeeded();
  await caption(wrk, "Who posts it, the rules, the pay: 0% fee for workers");
  await pause(wrk, 4000);
  await wrk.page.getByRole("button", { name: /start qualification/i }).click();
  await caption(wrk, "Qualify once: 10 items with known answers, 8 right to pass");
  const answerAll = async (submitName) => {
    for (let guard = 0; guard < 60; guard++) {
      // The labeler opens the instructions by themselves the first time on a project; close them so the keys reach it.
      if ((await wrk.page.getByRole("button", { name: "Start labelling" }).count()) > 0) await wrk.page.getByRole("button", { name: "Start labelling" }).click();
      const id = await wrk.page.locator("[data-item-id]").getAttribute("data-item-id");
      await wrk.page.keyboard.press((goldOf(id) ?? "A").toLowerCase());
      await wrk.page.waitForTimeout(450);
      const submit = wrk.page.getByRole("button", { name: submitName });
      if ((await submit.count()) > 0 && (await submit.isEnabled())) {
        await pause(wrk, 800);
        await submit.click();
        return;
      }
    }
    throw new Error("could not answer every item");
  };
  await answerAll(/^submit test/i);
  await wrk.page.getByText("READY FOR A BATCH").waitFor({ timeout: 30_000 });
  await caption(wrk, "Qualified. TaskFiber now opens a payment channel to the worker's browser node");
  await pause(wrk, 4000);
  keep(wrk, k);
  await wrk.page.locator("[data-payout-channel=open]").first().waitFor({ timeout: 8 * 60_000 }); // cut
  k = wrk.at();
  await caption(wrk, "The payout channel is ready");
  await pause(wrk, 2500);
  await wrk.page.getByRole("button", { name: /get a batch|continue your batch/i }).click();
  await wrk.page.locator("[data-item-id]").waitFor();
  await caption(wrk, "A batch: 18 real items and 2 hidden checks. Keys A / B, or tap on a phone");
  await answerAll(/^submit batch/i);
  await caption(wrk, "Submitted: both checks right, so the whole batch is paid at once over Fiber");
  await wrk.page.getByText(/^PAID /).waitFor({ timeout: 5 * 60_000 });
  await pause(wrk, 1000);
  await caption(wrk, "Paid in seconds. The payment hash and the preimage are the worker's receipt");
  await pause(wrk, 6000);
  keep(wrk, k);
  log("worker paid");

  // 3. Requester: released results, close and refund.
  k = req.at();
  // No reload: a full load stops the browser node (LESSONS F7), and the refund is paid to it. The dashboard polls.
  await req.page.getByText(/Results released/i).first().scrollIntoViewIfNeeded();
  await caption(req, "The requester sees only results whose worker has been paid");
  // The project page is in tabs (Overview, Results, Workers, Activity, Settings): results, then closing, are a tab each.
  await req.page.getByRole("tab", { name: /^Results/ }).click();
  await req.page.getByText("Released results").first().scrollIntoViewIfNeeded();
  await pause(req, 6000);
  await req.page.getByRole("tab", { name: /^Settings/ }).click();
  await req.page.getByRole("button", { name: /close project/i }).scrollIntoViewIfNeeded();
  await caption(req, "Close the project: the unspent budget comes back over Fiber to the same browser node");
  await pause(req, 2000);
  await req.page.getByRole("button", { name: /close project/i }).click();
  // The refund row itself ("Refund 19.6672 · paid"), not the activity list.
  await req.page.locator("div.flex.items-center", { hasText: /^Refund .*· paid$/ }).first().waitFor({ timeout: 5 * 60_000 });
  await caption(req, "Refunded over Fiber");
  await pause(req, 5000);
  keep(req, k);
  log("refunded");

  // 4. The operator view.
  if (process.env.ADMIN_TOKEN) {
    const adm = await part("operator");
    k = adm.at();
    await adm.page.goto(`${base}/admin`);
    await adm.page.getByPlaceholder("ADMIN_TOKEN").fill(process.env.ADMIN_TOKEN);
    await adm.page.getByPlaceholder("ADMIN_TOKEN").press("Enter");
    await adm.page.getByText(/payments/i).first().waitFor({ timeout: 20_000 });
    await caption(adm, "The operator view: blocked workers, payments, channels, grants. All on CKB testnet");
    await pause(adm, 7000);
    keep(adm, k);
    await adm.context.close();
  }
  await wrk.context.close();
  await req.context.close();
} finally {
  await browser.close();
}

// Join the kept spans in story order: requester up to funded, worker, requester after, operator.
const ffmpeg = [join(process.env.LOCALAPPDATA ?? "", "ms-playwright", "ffmpeg-1013", "ffmpeg-win64.exe")].find((f) => existsSync(f));
const videoOf = (name) => {
  const dir = join(out, `raw-${name}`);
  const f = readdirSync(dir).find((x) => x.endsWith(".webm"));
  const dest = join(out, `${name}.webm`);
  if (f) renameSync(join(dir, f), dest);
  return dest;
};
const files = Object.fromEntries(["requester", "worker", "operator"].map((n) => [n, existsSync(join(out, `raw-${n}`)) ? videoOf(n) : null]));
const order = [...marks.filter((m) => m[0] === "requester").slice(0, 2), ...marks.filter((m) => m[0] === "worker"), ...marks.filter((m) => m[0] === "requester").slice(2), ...marks.filter((m) => m[0] === "operator")];
writeFileSync(join(out, "marks.json"), JSON.stringify(order, null, 1));
if (!ffmpeg) {
  console.log("no ffmpeg found: the raw recordings and marks.json are in", out);
  process.exit(0);
}
const pieces = [];
order.forEach(([name, from, to], i) => {
  const piece = join(out, `piece-${i}.webm`);
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-ss", (from / 1000).toFixed(2), "-to", (to / 1000).toFixed(2), "-i", files[name], "-c:v", "libvpx-vp9", "-b:v", "1M", "-an", piece]);
  pieces.push(piece);
});
// Playwright's ffmpeg has no concat demuxer or filter: join in Chrome (stitch-videos.mjs), then re-encode once so the
// file carries its duration.
const joined = join(out, "joined.webm");
await stitch(joined, pieces);
execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-i", joined, "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "34", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1", join(out, "taskfiber-demo.webm")]);
log(`video: ${join(out, "taskfiber-demo.webm")}`);
