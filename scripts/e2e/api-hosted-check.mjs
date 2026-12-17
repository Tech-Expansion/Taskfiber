#!/usr/bin/env node
/**
 * The requester API on a hosted app, with no fnn node and no webhook receiver of our own (both are covered locally by
 * api-requester-flow.mjs): keys and their limits, a text project with model suggestions created by a key, another
 * account's key refused, a funding invoice, a key that may register the first node but not swap it, the webhook secret
 * shown only on creation, the webhook address guard (a private IP refused when saved; a name that resolves to a private
 * address refused when sending, without naming the address), a new test event replacing a failed one, closing, and the
 * revoked key refused.
 *
 *   node scripts/e2e/api-hosted-check.mjs [baseUrl]     (default https://taskfiber.texlabs.org)
 *
 * Moves no money: the project is never funded, and it is closed at the end.
 */
import dns from "node:dns";
import { readFileSync } from "node:fs";

dns.setDefaultResultOrder("ipv4first"); // IPv4 first: some networks have a flaky IPv6 route to Cloudflare
const base = process.argv.find((a) => a.startsWith("http")) ?? "https://taskfiber.texlabs.org";
const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
  step(`${ok ? "ok" : "FAIL"}: ${what}`);
};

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

try {
  const platform = await ok("GET", "/api/platform");
  step(`app at ${base}: node ${platform.nodeId.slice(0, 16)}…, ${platform.network}, payments ${platform.payments}`);
  check((await fetch(`${base}/developers`)).status === 200, "/developers answers 200");

  const { token: session } = await ok("POST", "/api/session", { body: { name: "API hosted check" } });
  const { key, record } = await ok("POST", "/api/me/api-keys", { token: session, body: { name: "hosted check" } });
  check(/^tfk_[A-Za-z0-9_-]{43}$/.test(key), `key made (${record.prefix}…)`);
  check((await call("POST", "/api/me/api-keys", { token: key, body: { name: "more" } })).status === 403, "the key cannot make keys (403)");
  check((await call("GET", "/api/me/webhook", { token: key })).status === 403, "the key cannot read the webhook (403)");

  const sample = JSON.parse(readFileSync("data/samples/reviews.json", "utf8"));
  const items = sample.items.map((i) => ({ payload: i.payload, goldAnswer: i.goldAnswer ?? null, suggestion: i.goldAnswer ? null : i.suggestion }));
  const created = await ok("POST", "/api/projects", {
    token: key,
    body: { title: "API hosted check", taskType: "text", labelSet: sample.labelSet, instructions: sample.instructions, priceCkb: "0.1", items, details: { visibility: "unlisted" } },
  });
  const id = created.project.id;
  check(created.project.taskType === "text" && created.project.status === "funding", `text project ${id} created by the key, budget ${Number(created.estimate.total) / 1e8} CKB`);
  const dash = await ok("GET", `/api/projects/${id}`, { token: key });
  check(dash.dashboard.counts.items === 60 && dash.dashboard.counts.gold === 40, "60 real and 40 check items");
  const mixed = await call("POST", "/api/projects", { token: key, body: { title: "x", taskType: "text", instructions: "", priceCkb: "0.1", items: items.map((i, n) => (n === 50 ? { ...i, suggestion: null } : i)) } });
  check(mixed.status === 400 && /every real item, or on none/.test(mixed.text), "a guess on only some real items is refused (400)");

  const { token: other } = await ok("POST", "/api/session", { body: { name: "API hosted check, other" } });
  const { key: otherKey, record: otherRecord } = await ok("POST", "/api/me/api-keys", { token: other, body: { name: "other" } });
  check((await call("GET", `/api/projects/${id}`, { token: otherKey })).status === 403, "another account's key cannot read the project (403)");
  check((await call("POST", `/api/projects/${id}/close`, { token: otherKey })).status === 403, "nor close it (403)");

  const { funding } = await ok("POST", `/api/projects/${id}/funding`, { token: key, body: {} });
  check(/^fibt/.test(funding.invoice) && funding.amount === created.estimate.total, "the key gets the funding invoice for the budget");

  // A key may register the first node, never swap it for another (refunds go to it); a session may.
  const [nodeA, nodeB] = ["02" + "11".repeat(32), "03" + "22".repeat(32)];
  check((await call("POST", "/api/node", { token: key, body: { nodeId: nodeA, kind: "external" } })).status === 200, "the key registers the first node");
  const swap = await call("POST", "/api/node", { token: key, body: { nodeId: nodeB, kind: "external" } });
  check(swap.status === 403 && /signed-in session/.test(swap.text), "the key cannot swap the node for another (403)");
  check((await ok("GET", "/api/node", { token: key })).node.nodeId === nodeA, "the node is unchanged");
  check((await call("POST", "/api/node", { token: session, body: { nodeId: nodeB, kind: "external" } })).status === 200, "a session can change it");

  const literal = await call("PUT", "/api/me/webhook", { token: session, body: { url: "https://127.0.0.1/hook" } });
  check(literal.status === 400 && /private network/.test(literal.text), "a private IP is refused when saved (400)");
  check((await call("PUT", "/api/me/webhook", { token: session, body: { url: "http://example.com/hook" } })).status === 400, "http:// is refused (400)");
  // A public name whose DNS answer is a private address: accepted when saved, refused at connection time.
  const made = await ok("PUT", "/api/me/webhook", { token: session, body: { url: "https://10.0.0.1.nip.io/taskfiber" } });
  check(/^whsec_/.test(made.webhook.secret ?? ""), "a new webhook answers its secret");
  const read = await ok("GET", "/api/me/webhook", { token: session });
  check(read.webhook.secret === undefined && read.webhook.secretHint === made.webhook.secret.slice(-4), "reading it gives only the last 4 characters");
  await ok("POST", "/api/me/webhook/test", { token: session, body: {} });
  let delivery = null;
  for (let i = 0; i < 40 && !delivery?.lastError; i++) {
    await sleep(500);
    delivery = (await ok("GET", "/api/me/webhook", { token: session })).deliveries[0];
  }
  check(!!delivery && delivery.status !== "delivered" && /private address/.test(delivery.lastError ?? ""), `a name resolving to a private address is never contacted: "${delivery?.lastError}"`);
  check(!/\b10\.0\.0\.1\b(?!\.nip)/.test(delivery?.lastError ?? ""), "the error does not name the private address");
  // The failed test waits to retry; a new one replaces it, so a fixed endpoint can be tested at once.
  await ok("POST", "/api/me/webhook/test", { token: session, body: {} });
  const tests = (await ok("GET", "/api/me/webhook", { token: session })).deliveries.filter((d) => d.type === "webhook.test");
  check(tests[0]?.status === "pending" && tests[1]?.lastError === "replaced by a new test event", "a new test event replaces the failed one");
  await ok("DELETE", "/api/me/webhook", { token: session });
  const after = await ok("GET", "/api/me/webhook", { token: session });
  check(after.webhook === null && after.deliveries.every((d) => d.status !== "pending"), "removed; nothing left pending");

  await ok("POST", `/api/projects/${id}/close`, { token: key });
  await ok("DELETE", `/api/me/api-keys/${record.id}`, { token: session });
  await ok("DELETE", `/api/me/api-keys/${otherRecord.id}`, { token: other });
  check((await call("GET", "/api/projects", { token: key })).status === 401, "the revoked key is refused (401)");
} catch (e) {
  failures.push(String(e instanceof Error ? e.message : e));
  step(`ERROR: ${e instanceof Error ? e.message : e}`);
}
console.log(failures.length ? `\nFAILED (${failures.length}):\n- ${failures.join("\n- ")}` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
