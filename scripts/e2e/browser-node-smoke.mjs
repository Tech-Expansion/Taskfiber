#!/usr/bin/env node
/**
 * Smoke test of the real browser Fiber node: opens /work in the system's Chrome (playwright-core, no browser download),
 * starts a session, creates the node's key, starts fiber-js, and waits until the node is connected to the platform's
 * fnn over WebSocket and registered. Needs `npm run dev` and the spike nodes running.
 *
 *   node scripts/e2e/browser-node-smoke.mjs [baseUrl] [--headed]
 */
import { chromium } from "playwright-core";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const headed = process.argv.includes("--headed");
const shots = process.env.SHOTS_DIR ?? ".";

// CHROME_ARGS: one extra Chrome flag, e.g. --host-resolver-rules=MAP <host> <ip> while a new hostname is still
// negatively cached by the local resolver.
const browser = await chromium.launch({ channel: "chrome", headless: !headed, args: process.env.CHROME_ARGS ? [process.env.CHROME_ARGS] : [] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(String(e)));

const t0 = Date.now();
await page.goto(`${base}/work`);
await page.getByPlaceholder("Display name").fill(`Smoke ${Date.now() % 10000}`);
await page.getByRole("button", { name: /continue/i }).click();
await page.getByPlaceholder("Node password").fill("taskfiber-smoke-pass");
await page.getByPlaceholder("Repeat password").fill("taskfiber-smoke-pass");
await page.getByRole("button", { name: /create & start node/i }).click();
console.log("isolated:", await page.evaluate(() => crossOriginIsolated));
try {
  await page.getByText("Node online").first().waitFor({ timeout: 120_000 });
  console.log(`node online after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
} catch (e) {
  console.log("node did not come online:", String(e).slice(0, 200));
}
await page.screenshot({ path: `${shots}/smoke-work.png`, fullPage: true });
const nodeId = await page.evaluate(async () => (await (await fetch("/api/node")).json()).node?.nodeId ?? null);
console.log("registered node:", nodeId);
if (errors.length) console.log("console errors:\n" + errors.slice(0, 10).join("\n"));
await browser.close();
