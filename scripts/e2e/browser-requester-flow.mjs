#!/usr/bin/env node
/**
 * End to end in a real browser, on CKB testnet: a new requester creates a project from the pairwise sample, starts a
 * browser Fiber node, funds the project from it (grant → channel opened by the platform and accepted by the browser
 * node → payment of the platform's invoice), then closes the project and gets the unspent budget refunded to the same
 * browser node over Fiber.
 *
 *   node scripts/e2e/browser-requester-flow.mjs [--topup <ckb>] [--headed] [baseUrl]
 *
 * With --topup, the requester then tops the project up from the same browser node: its first channel is spent, so this
 * exercises the top-up channel (grant and channel sized to the top-up).
 *
 * Needs `npm run dev` (with .env.local: real payments, grant wallet) and the spike nodes running.
 */
import { chromium } from "playwright-core";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const headed = process.argv.includes("--headed");
const ti = process.argv.indexOf("--topup");
const topup = ti > 0 ? process.argv[ti + 1] : null;
const shots = process.env.SHOTS_DIR ?? ".";
const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);

// CHROME_ARGS: one extra Chrome flag, e.g. --host-resolver-rules=MAP <host> <ip> while a new hostname is still
// negatively cached by the local resolver.
const browser = await chromium.launch({ channel: "chrome", headless: !headed, args: process.env.CHROME_ARGS ? [process.env.CHROME_ARGS] : [] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => void d.accept());
const shot = (name) => page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });

try {
  await page.goto(`${base}/requester`);
  await page.getByPlaceholder("Display name").fill(`E2E lab ${Date.now() % 10000}`);
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByRole("link", { name: /new project/i }).click();
  await page.getByRole("button", { name: /use the sample dataset/i }).click();
  await page.getByText(/Sample dataset:/).waitFor();
  await page.getByPlaceholder("e.g. Rate assistant answers").fill("E2E: rate answers");
  const price = page.locator("input[inputmode=decimal]");
  await price.fill("0.2");
  await shot("req-1-new-project");
  await page.getByRole("button", { name: /create project/i }).click();
  await page.waitForURL(/\/requester\/prj_/);
  step(`project created: ${page.url()}`);

  await page.getByPlaceholder("Node password").fill("taskfiber-e2e-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-e2e-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText("Node online").first().waitFor({ timeout: 120_000 });
  step("browser node online");

  await page.getByRole("button", { name: /fund from my fiber node/i }).click();
  await page.getByText("Live", { exact: true }).waitFor({ timeout: 10 * 60_000 });
  step("funded from the browser node over Fiber (grant, channel, payment)");
  await shot("req-2-funded");

  if (topup) {
    await page.locator("input[inputmode=decimal]").fill(topup);
    await page.getByRole("button", { name: /add ckb/i }).click();
    await page.getByText(/Topped up .* over Fiber/).waitFor({ timeout: 10 * 60_000 });
    step(`topped up ${topup} CKB from the same browser node (top-up channel)`);
    await shot("req-2b-topped-up");
  }

  await page.getByRole("button", { name: /close project/i }).click();
  await page.getByText(/Refund .* paid/).waitFor({ timeout: 5 * 60_000 });
  step("unspent budget refunded to the browser node over Fiber");
  await shot("req-3-refunded");
} catch (e) {
  step(`FAILED: ${String(e).slice(0, 300)}`);
  await shot("req-failed");
  process.exitCode = 1;
} finally {
  if (errors.length) console.log("page errors:\n" + errors.slice(0, 10).join("\n"));
  await browser.close();
}
