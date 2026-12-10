#!/usr/bin/env node
/**
 * End to end in a real browser, on CKB testnet: a new requester creates a project from the pairwise sample, starts a
 * browser Fiber node, funds the project from it (grant → channel opened by the platform and accepted by the browser
 * node → payment of the platform's invoice), then closes the project and gets the unspent budget refunded to the same
 * browser node over Fiber.
 *
 *   [BROWSER=chrome|edge|firefox|webkit|iphone|pixel] node scripts/e2e/browser-requester-flow.mjs [--topup <ckb>] [--keep-open] [--title <t>] [--name <n>] [--image] [--details] [--headed] [baseUrl]
 *
 * With --topup, the requester then tops the project up from the same browser node: its first channel is spent, so this
 * exercises the top-up channel (grant and channel sized to the top-up).
 *
 * Needs `npm run dev` (with .env.local: real payments, grant wallet) and the local nodes running.
 */
import { appendFileSync } from "node:fs";
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const headed = process.argv.includes("--headed");
// --keep-open: skip closing the project, so it stays funded for worker runs (browser-worker-flow.mjs --project <id>).
const keepOpen = process.argv.includes("--keep-open");
const withDetails = process.argv.includes("--details");
// --title, --name: the project's title and the requester's name (defaults: "E2E: rate answers", "E2E lab …").
const argValue = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const title = argValue("--title", "E2E: rate answers");
const labName = argValue("--name", `E2E lab ${Date.now() % 10000}`);
const ti = process.argv.indexOf("--topup");
const topup = ti > 0 ? process.argv[ti + 1] : null;
const shots = process.env.SHOTS_DIR ?? ".";
const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);

// CHROME_ARGS: one extra Chrome flag, e.g. --host-resolver-rules=MAP <host> <ip> while a new hostname is still
// negatively cached by the local resolver.
// BROWSER: chrome (default), edge, firefox, webkit, iphone or pixel (scripts/e2e/browsers.mjs).
const { browser, context, name: browserName } = await openBrowser(undefined, { headed });
const page = await context.newPage();
console.log(`browser: ${browserName}`);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
// CONSOLE_LOG=<file>: every console line of the page (the browser node logs there), for debugging.
if (process.env.CONSOLE_LOG) page.on("console", (m) => appendFileSync(process.env.CONSOLE_LOG, `${new Date().toISOString()} ${m.type()} ${m.text().replace(/%c/g, "").slice(0, 400)}
`));
page.on("dialog", (d) => void d.accept());
const shot = (name) => page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });

try {
  await page.goto(`${base}/requester`);
  await page.getByPlaceholder("Display name").fill(labName);
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByRole("link", { name: /new project/i }).first().click();
  // --image: an image classification project (the pets sample) instead of pairwise.
  if (process.argv.includes("--image")) await page.getByRole("button", { name: /image classification/i }).click();
  await page.getByRole("button", { name: /use the sample dataset/i }).click();
  await page.getByText(/Sample dataset:/).waitFor();
  await page.getByPlaceholder("e.g. Rate assistant answers").fill(title);
  const price = page.locator("input[inputmode=decimal]");
  await price.fill("0.2");
  // --details: fill the project's extra fields (summary, organisation, languages, limits) through the form.
  if (withDetails) {
    await page.getByPlaceholder("e.g. Pick the more helpful of two chatbot answers").fill("Pick the more helpful of two chatbot answers");
    await page.getByLabel("Category").selectOption("ai-evaluation");
    await page.getByPlaceholder("e.g. rlhf, chatbots").fill("rlhf, chatbots");
    await page.getByPlaceholder("Your company or team").fill(labName);
    await page.getByPlaceholder("e.g. @openlab or team@example.com").fill("@openlab");
    await page.getByText("Workers, quality and limits").click();
    await page.getByPlaceholder("e.g. English").fill("English");
    await page.getByLabel("Time per batch").selectOption("45");
    await page.getByPlaceholder("No limit").fill("3");
  }
  await shot("req-1-new-project");
  await page.getByRole("button", { name: /create project/i }).click();
  // New project asks for a confirmation with the total before it creates anything.
  await page.getByRole("button", { name: /confirm and create/i }).click();
  await page.waitForURL(/\/requester\/prj_/);
  step(`project created: ${page.url()}`);
  if (withDetails) {
    // The project page is in tabs: details, the node, top-up and closing are under Settings.
    await page.getByRole("tab", { name: /^Settings/ }).click();
    await page.getByText("Pick the more helpful of two chatbot answers").first().waitFor({ timeout: 15_000 });
    await page.getByText("45 minutes per batch").waitFor({ timeout: 5_000 });
    await page.getByText("Up to 3 per worker").waitFor({ timeout: 5_000 });
    step("the project's details are on its dashboard");
  }

  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await page.getByPlaceholder("Node password").isVisible())) await page.locator("[data-node-menu]").click();
  await page.getByPlaceholder("Node password").fill("taskfiber-e2e-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-e2e-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  step("browser node online");

  await page.getByRole("button", { name: /fund from my fiber node/i }).click();
  await page.getByText("Live", { exact: true }).waitFor({ timeout: 10 * 60_000 });
  step("funded from the browser node over Fiber (grant, channel, payment)");
  await shot("req-2-funded");

  if (topup) {
    await page.getByRole("tab", { name: /^Settings/ }).click();
    await page.locator("input[inputmode=decimal]").fill(topup);
    await page.getByRole("button", { name: /add ckb/i }).click();
    await page.getByText(/Topped up .* over Fiber/).waitFor({ timeout: 10 * 60_000 });
    step(`topped up ${topup} CKB from the same browser node (top-up channel)`);
    await shot("req-2b-topped-up");
  }

  if (keepOpen) {
    step(`left open for workers (--keep-open): ${page.url().split("/").pop()}`);
  } else {
    await page.getByRole("tab", { name: /^Settings/ }).click();
    await page.getByRole("button", { name: /close project/i }).click();
    await page.getByText(/Refund .* paid/).waitFor({ timeout: 5 * 60_000 });
    step("unspent budget refunded to the browser node over Fiber");
    await shot("req-3-refunded");
  }
} catch (e) {
  step(`FAILED: ${String(e).slice(0, 300)}`);
  await shot("req-failed");
  process.exitCode = 1;
} finally {
  if (errors.length) console.log("page errors:\n" + errors.slice(0, 10).join("\n"));
  await browser.close();
}
