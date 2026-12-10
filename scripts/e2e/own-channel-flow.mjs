#!/usr/bin/env node
/**
 * End to end in a real browser, on CKB testnet: a requester funds a project from a channel its browser node opened
 * with CKB of its own, with no grant from TaskFiber.
 *
 * A new requester creates a project from the pairwise sample and starts a browser Fiber node beside the funding panel.
 * The node's on-chain address is read from the page and sent testnet CKB (scripts/e2e/send-ckb.ts, from the local grant
 * wallet, as the faucet would). The requester opens a channel from "Your Fiber node" (TaskFiber's node opens it, the
 * browser node accepts with the share typed in), funds the project over it, checks that no grant was made, closes the
 * project and gets the unspent budget refunded over Fiber.
 *
 *   [BROWSER=chrome|edge|firefox|webkit|iphone|pixel] node scripts/e2e/own-channel-flow.mjs [--headed] [baseUrl]
 *
 * Needs the app with real payments (.env.local: grant wallet) and the local nodes running. SHOTS_DIR: where the
 * screenshots go (outside the project while `next dev` runs: docs/LESSONS.md N7).
 */
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const shots = process.env.SHOTS_DIR ?? tmpdir();
const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);

const { browser, context, name: browserName } = await openBrowser(undefined, { headed: process.argv.includes("--headed") });
const page = await context.newPage();
console.log(`browser: ${browserName}`);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => void d.accept());
const shot = (name) => page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
const getJson = (path) => page.evaluate(async (p) => (await fetch(p)).json(), path);
/** Visible elements whose box runs past the screen's right edge (a long address or a wide row on a phone). */
const overflowing = () =>
  page.evaluate(() =>
    [...document.querySelectorAll("main *")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.right > window.innerWidth + 1;
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`),
  );
async function checkFits(when) {
  const out = await overflowing();
  if (out.length) throw new Error(`wider than the screen ${when}: ${out.join(", ")}`);
}

try {
  await page.goto(`${base}/requester`);
  await page.getByPlaceholder("Display name").fill(`Own channel lab ${Date.now() % 10000}`);
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByRole("link", { name: /new project/i }).first().click();
  await page.getByRole("button", { name: /use the sample dataset/i }).click();
  await page.getByText(/Sample dataset:/).waitFor();
  await page.getByPlaceholder("e.g. Rate assistant answers").fill("E2E: own channel");
  await page.locator("input[inputmode=decimal]").fill("0.2");
  await page.getByRole("button", { name: /create project/i }).click();
  // New project asks for a confirmation with the total before it creates anything.
  await page.getByRole("button", { name: /confirm and create/i }).click();
  await page.waitForURL(/\/requester\/prj_/);
  const projectId = page.url().split("/").pop();
  step(`project created: ${projectId}`);

  // The node panel sits beside the funding panel while the project waits for funding.
  await page.getByText(/Your Fiber node pays the budget/).waitFor();
  // The node card is behind the header's node button (since 2026-12-10), except next to a project waiting for funding.
  if (!(await page.getByPlaceholder("Node password").isVisible())) await page.locator("[data-node-menu]").click();
  await page.getByPlaceholder("Node password").fill("taskfiber-e2e-pass");
  await page.getByPlaceholder("Repeat password").fill("taskfiber-e2e-pass");
  await page.getByRole("button", { name: /create & start node/i }).click();
  await page.getByText("Node online").filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  const wallet = page.locator("[data-node-wallet]");
  await wallet.waitFor({ timeout: 30_000 });
  const address = await wallet.getAttribute("data-node-address");
  step(`browser node online; its address ${address.slice(0, 16)}…`);
  await page.locator("[data-funding-route=setup]").waitFor({ timeout: 30_000 });

  // CKB of its own: the share the form suggests (budget + 105, at least 150) plus 62 for the change and the fee, and a
  // margin.
  await page.getByRole("button", { name: /open a channel/i }).click();
  const suggested = Number(await page.getByLabel("CKB your node puts into the channel").inputValue());
  step(`the form suggests a share of ${suggested} CKB`);
  const send = suggested + 62 + 20;
  console.log(execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/e2e/send-ckb.ts", address, String(send)], { encoding: "utf8" }).trim());
  for (const end = Date.now() + 5 * 60_000; Date.now() < end; await page.waitForTimeout(2_000)) {
    const b = await page.locator("[data-node-balance]").getAttribute("data-node-balance");
    if (b && BigInt(b) >= BigInt(send) * 100_000_000n) break;
  }
  step(`${send} CKB arrived on chain at the node's address`);
  await checkFits("with the open-channel form");
  await shot("own-1-funded-address");

  await page.getByRole("button", { name: /^open channel$/i }).click();
  await page.locator(`[data-channel-state=ChannelReady]`).first().waitFor({ timeout: 10 * 60_000 });
  step(`channel open from the node's own CKB (${suggested} CKB share)`);
  await page.locator("[data-funding-route=channel]").waitFor({ timeout: 30_000 });
  await checkFits("with the channel listed");
  await shot("own-2-channel-ready");

  await page.getByRole("button", { name: /fund from my fiber node/i }).click();
  await page.getByText("Live", { exact: true }).waitFor({ timeout: 5 * 60_000 });
  const setup = await getJson(`/api/node/setup?purpose=requester&ref=${projectId}`);
  if (setup.grant !== null) throw new Error(`a grant was made for the project: ${JSON.stringify(setup.grant)}`);
  step("funded over the own channel, with no grant");
  await shot("own-3-live");

  // The project page is in tabs: details, the node, top-up and closing are under Settings.
  await page.getByRole("tab", { name: /^Settings/ }).click();
  await page.getByRole("button", { name: /close project/i }).click();
  await page.getByText(/Refund .* paid/).waitFor({ timeout: 5 * 60_000 });
  step("unspent budget refunded to the browser node over Fiber");
  await shot("own-4-refunded");
} catch (e) {
  step(`FAILED: ${String(e).slice(0, 400)}`);
  await shot("own-failed").catch(() => {});
  process.exitCode = 1;
} finally {
  if (errors.length) console.log("page errors:\n" + errors.slice(0, 10).join("\n"));
  await browser.close();
}
