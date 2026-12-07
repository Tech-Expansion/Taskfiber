#!/usr/bin/env node
/**
 * End to end, no browser: a requester drives TaskFiber from code on CKB testnet, with an API key and a webhook, and
 * pays from its own fnn node (the local requester node).
 *
 *   1. a session makes an API key (the key itself may not manage keys or the webhook);
 *   2. a webhook to a local receiver; the test event arrives signed;
 *   3. the key creates a text project with model suggestions (data/samples/reviews.json); another account's key cannot
 *      read it;
 *   4. the key registers the fnn node and asks for the funding invoice; the node pays it; project.funded arrives;
 *   5. simulated workers (scripts/simulate-workers.ts) label and are paid; results.released arrives; the key downloads
 *      the results (JSON and CSV with the model's guess and whether the workers agreed);
 *   6. the key closes the project; refund.invoice_requested arrives; the node makes the invoice, the key attaches it;
 *      refund.paid and project.closed arrive;
 *   7. the key is revoked and stops working.
 * Every webhook must carry a valid signature, and no delivery id may arrive twice.
 *
 *   node scripts/e2e/api-requester-flow.mjs [baseUrl]
 *
 * Needs the local nodes and `npm run dev` started with WEBHOOKS_ALLOW_PRIVATE=1 (the receiver is http://127.0.0.1).
 * REQUESTER_RPC (default http://127.0.0.1:8347), HOOK_PORT (default 4100), PRICE_CKB (default 0.2).
 */
import { spawn } from "node:child_process";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const rpcUrl = process.env.REQUESTER_RPC ?? "http://127.0.0.1:8347";
const hookPort = Number(process.env.HOOK_PORT ?? 4100);
const price = process.env.PRICE_CKB ?? "0.2";

const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
function check(ok, what) {
  if (ok) step(`ok: ${what}`);
  else {
    failures.push(what);
    step(`FAIL: ${what}`);
  }
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, text };
}
async function ok(method, path, opts) {
  const r = await call(method, path, opts);
  if (r.status < 200 || r.status > 299) throw new Error(`${method} ${path}: HTTP ${r.status} ${r.text.slice(0, 300)}`);
  return r.data;
}

let rpcId = 1;
async function rpc(method, params) {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params: params === undefined ? [] : [params] }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result;
}

// The webhook receiver: checks every signature with the secret it is given, keeps what arrived.
let secret = null;
const received = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const header = req.headers["taskfiber-signature"] ?? "";
    const parts = Object.fromEntries(String(header).split(",").map((p) => p.split("=")));
    const want = createHmac("sha256", secret ?? "").update(`${parts.t}.${body}`).digest("hex");
    const valid = !!parts.v1 && parts.v1.length === want.length && timingSafeEqual(Buffer.from(parts.v1), Buffer.from(want)) && Math.abs(Date.now() / 1000 - Number(parts.t)) < 300;
    const event = JSON.parse(body);
    received.push({ event, valid, delivery: req.headers["taskfiber-delivery"], type: req.headers["taskfiber-event"] });
    step(`webhook ${event.type}${valid ? "" : " (BAD SIGNATURE)"} ${JSON.stringify(event.data)}`);
    res.writeHead(204).end();
  });
});
await new Promise((r) => server.listen(hookPort, "127.0.0.1", r));

async function waitFor(type, { timeoutMs = 120_000, where = () => true } = {}) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const hit = received.find((r) => r.event.type === type && where(r.event));
    if (hit) return hit.event;
    if (Date.now() > end) throw new Error(`no ${type} webhook within ${timeoutMs / 1000} s`);
    await sleep(500);
  }
}

try {
  const platform = await ok("GET", "/api/platform");
  step(`app at ${base}: platform node ${platform.nodeId.slice(0, 16)}…, payments ${platform.payments}`);

  // 1. A session, and a key made with it.
  const { token: session } = await ok("POST", "/api/session", { body: { name: "API e2e" } });
  const { key, record } = await ok("POST", "/api/me/api-keys", { token: session, body: { name: "e2e script" } });
  check(/^tfk_[A-Za-z0-9_-]{43}$/.test(key), `key made (${record.prefix}…)`);
  check((await call("GET", "/api/me/api-keys", { token: key })).status === 403, "the key cannot list or make keys (403)");
  check((await call("PUT", "/api/me/webhook", { token: key, body: { url: "https://example.com/x" } })).status === 403, "the key cannot set the webhook (403)");

  // 2. The webhook, and its test event.
  const hook = await ok("PUT", "/api/me/webhook", { token: session, body: { url: `http://127.0.0.1:${hookPort}/hook` } });
  secret = hook.webhook.secret;
  check(/^whsec_/.test(secret), "webhook set, secret given");
  await ok("POST", "/api/me/webhook/test", { token: session, body: {} });
  await waitFor("webhook.test", { timeoutMs: 30_000 });

  // 3. A text project with the model's guesses, created with the key.
  const sample = JSON.parse(readFileSync("data/samples/reviews.json", "utf8"));
  const items = sample.items.map((i) => ({ payload: i.payload, goldAnswer: i.goldAnswer ?? null, suggestion: i.goldAnswer ? null : i.suggestion }));
  const created = await ok("POST", "/api/projects", {
    token: key,
    body: { title: `API e2e ${new Date().toISOString().slice(11, 19)}`, taskType: "text", labelSet: sample.labelSet, instructions: sample.instructions, priceCkb: price, items, details: { visibility: "unlisted" } },
  });
  const projectId = created.project.id;
  step(`project ${projectId}: ${items.length} items, budget ${Number(created.estimate.total) / 1e8} CKB`);
  const { token: otherSession } = await ok("POST", "/api/session", { body: { name: "API e2e other" } });
  const { key: otherKey } = await ok("POST", "/api/me/api-keys", { token: otherSession, body: { name: "other" } });
  const peek = await call("GET", `/api/projects/${projectId}`, { token: otherKey });
  check(peek.status === 403, `another account's key cannot read the project (${peek.status})`);
  check((await call("GET", `/api/projects/${projectId}/results`, { token: otherKey })).status === 403, "nor its results");

  // 4. Register the node, fund from it.
  const info = await rpc("node_info");
  await ok("POST", "/api/node", { token: key, body: { nodeId: info.pubkey, kind: "external" } });
  const { funding } = await ok("POST", `/api/projects/${projectId}/funding`, { token: key, body: {} });
  step(`funding invoice for ${Number(funding.amount) / 1e8} CKB`);
  const sent = await rpc("send_payment", { invoice: funding.invoice, tlc_expiry_limit: `0x${(420 * 60_000).toString(16)}` });
  for (let i = 0; ; i++) {
    const p = await rpc("get_payment", { payment_hash: sent.payment_hash });
    if (p.status === "Success") break;
    if (p.status === "Failed" || i > 300) throw new Error(`funding payment ${p.status}: ${p.failed_error ?? "timeout"}`);
    await sleep(200);
  }
  step("funding paid from the fnn node");
  const funded = await waitFor("project.funded", { where: (e) => e.projectId === projectId });
  check(funded.data.amount === String(funding.amount), "project.funded carries the amount");
  const live = await ok("GET", `/api/projects/${projectId}`, { token: key });
  check(live.dashboard.project.status === "active", "the project is live");

  // 5. Workers (simulated, paid for real into the local worker node), then results.
  step("simulated workers: 3 careful bots, one batch each");
  await new Promise((resolve, reject) => {
    const child = spawn("npx", ["tsx", "scripts/simulate-workers.ts", "--project", projectId, "--honest", "3", "--clickers", "0", "--batches", "1"], {
      stdio: ["ignore", "inherit", "inherit"],
      shell: process.platform === "win32",
      env: { ...process.env, SIM_APP_URL: base },
    });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`simulator exited ${code}`))));
  });
  const released = await waitFor("results.released", { where: (e) => e.projectId === projectId && e.data.released > 0, timeoutMs: 180_000 });
  step(`results.released: ${released.data.released} of ${released.data.items}`);
  const results = await ok("GET", `/api/projects/${projectId}/results`, { token: key });
  check(results.results.length > 0, `${results.results.length} results released`);
  check(results.results.every((r) => typeof r.suggestion === "string"), "each result carries the model's guess");
  const csv = (await call("GET", `/api/projects/${projectId}/results?format=csv`, { token: key })).text;
  check(/suggestion,agrees_with_suggestion/.test(csv.split("\n")[0]), "the CSV has suggestion and agrees_with_suggestion");
  const dash = await ok("GET", `/api/projects/${projectId}`, { token: key });
  if (dash.dashboard.model) step(`model agreement: ${dash.dashboard.model.agreed} of ${dash.dashboard.model.compared}`);

  // 6. Close, and take the refund into the node.
  await ok("POST", `/api/projects/${projectId}/close`, { token: key });
  step("closed; waiting for the refund request");
  const wanted = await waitFor("refund.invoice_requested", { where: (e) => e.projectId === projectId, timeoutMs: 300_000 });
  const requests = await ok("GET", "/api/invoice-requests", { token: key });
  const request = requests.requests.find((r) => r.transferId === wanted.data.transferId);
  check(!!request && request.amount === wanted.data.amount, `refund of ${Number(wanted.data.amount) / 1e8} CKB requested`);
  const inv = await rpc("new_invoice", {
    amount: `0x${BigInt(wanted.data.amount).toString(16)}`,
    currency: "Fibt",
    description: request.description,
    expiry: "0xe10",
    payment_preimage: `0x${randomBytes(32).toString("hex")}`,
    hash_algorithm: "sha256",
  });
  await ok("POST", `/api/transfers/${wanted.data.transferId}/invoice`, { token: key, body: { invoice: inv.invoice_address } });
  const refunded = await waitFor("refund.paid", { where: (e) => e.projectId === projectId });
  check(refunded.data.transferId === wanted.data.transferId, "refund.paid");
  const status = await rpc("get_invoice", { payment_hash: inv.invoice.data.payment_hash });
  check(status.status === "Paid", `the node's refund invoice is ${status.status}`);
  await waitFor("project.closed", { where: (e) => e.projectId === projectId });

  // 7. Revoke.
  await ok("DELETE", `/api/me/api-keys/${record.id}`, { token: session });
  check((await call("GET", "/api/projects", { token: key })).status === 401, "the revoked key is refused (401)");

  const ids = received.map((r) => r.delivery);
  check(received.every((r) => r.valid), `all ${received.length} webhooks signed correctly`);
  check(new Set(ids).size === ids.length, "no delivery arrived twice");
  check(received.every((r) => r.type === r.event.type), "TaskFiber-Event matches the body");
  step(`webhooks: ${received.map((r) => r.event.type).join(", ")}`);
} catch (e) {
  failures.push(String(e instanceof Error ? e.message : e));
  step(`ERROR: ${e instanceof Error ? e.message : e}`);
} finally {
  server.close();
}
console.log(failures.length ? `\nFAILED (${failures.length}):\n- ${failures.join("\n- ")}` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
