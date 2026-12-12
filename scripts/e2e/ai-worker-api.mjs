#!/usr/bin/env node
/**
 * An AI model as a worker through the API only, end to end on CKB testnet: no browser (docs/API.md, "Workers and AI
 * agents"). The agent works with an API key, and its wallet is its own fnn node:
 * 1. the account: an API key given with --key (made on /developers by a person: the agent never holds the session), or
 *    a new account whose session makes one key and is then dropped;
 * 2. the wallet: connect to TaskFiber's node, register the node with its funding lock;
 * 3. the model picks a project and takes its qualification; once qualified, TaskFiber grants the node its channel share
 *    and opens a channel, which the node accepts (accept_channel); a node that already has a ready channel skips this;
 * 4. the model labels batches; the script answers the platform's invoice requests with invoices from the fnn node, and
 *    the payouts arrive over Fiber.
 * The brain and the report are scripts/e2e/ai-model.mjs; ai-worker.mjs does the same through the site.
 *
 *   node scripts/e2e/ai-worker-api.mjs [--model gemma3:4b] [--batches 2] [--project <id>] [--fnn http://127.0.0.1:8337]
 *     [--key tfk_…] [--dial <multiaddr of TaskFiber's node>] [baseUrl]
 *
 * fnn 0.10.1 cannot dial wss (TransportError NotSupported, measured 2026-12-12), so the node needs a TCP address of the
 * platform's node: the first non-WebSocket one in /api/platform's dialAddrs, or --dial.
 *
 * Needs the app with real payments, the platform's fnn node, the worker's fnn node, active projects, and Ollama
 * (OLLAMA_URL, default http://127.0.0.1:11434).
 */
import { randomBytes } from "node:crypto";
import { aiModel, checkOllama, printReport } from "./ai-model.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const base = process.argv.find((a, i) => a.startsWith("http") && !process.argv[i - 1]?.startsWith("--")) ?? "http://localhost:3200";
const model = arg("model", "gemma3:4b");
const batches = Number(arg("batches", "2"));
const onlyProject = arg("project", null);
const fnnUrl = arg("fnn", "http://127.0.0.1:8337");
const givenKey = arg("key", process.env.TASKFIBER_API_KEY ?? null);
const dialArg = arg("dial", null);
const ollama = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";

const t0 = Date.now();
const step = (msg) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rpcId = 1;
async function fnn(method, params = {}) {
  const res = await fetch(fnnUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params: [params] }) });
  const json = await res.json();
  if (json.error) throw new Error(`fnn ${method}: ${json.error.message}`);
  return json.result;
}

let token = null;
async function api(method, path, body) {
  const res = await fetch(new URL(path, base), {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(`${method} ${path}: ${res.status} ${json.error?.message ?? json.message ?? ""}`);
    e.code = json.error?.code ?? json.code;
    throw e;
  }
  return json;
}

const fetchImage = async (path) => {
  const res = await fetch(new URL(path, base), { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`image ${path}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer()).toString("base64");
};
const { label, pickProject } = aiModel({ model, ollama, fetchImage });

/** Labels a list of items with the model; returns Map(itemId → { value, clean, ms }). */
async function labelItems(project, items) {
  const answers = new Map();
  for (const item of items) {
    const started = Date.now();
    const { value, clean } = await label(project, item);
    answers.set(item.id, { value, clean, ms: Date.now() - started });
  }
  return answers;
}

// The wallet's side: answer every invoice request (payouts owed to this worker) with an invoice from the fnn node.
let responding = true;
const answered = new Set();
async function invoiceResponder() {
  while (responding) {
    try {
      const { requests } = await api("GET", "/api/invoice-requests");
      for (const r of requests) {
        if (answered.has(r.transferId)) continue;
        const inv = await fnn("new_invoice", {
          amount: `0x${BigInt(r.amount).toString(16)}`,
          currency: "Fibt",
          description: r.description,
          expiry: "0xe10",
          payment_preimage: `0x${randomBytes(32).toString("hex")}`,
          hash_algorithm: "sha256",
        });
        await api("POST", `/api/transfers/${r.transferId}/invoice`, { invoice: inv.invoice_address });
        answered.add(r.transferId);
      }
    } catch (e) {
      if (responding) step(`invoice responder: ${String(e.message ?? e).slice(0, 160)}`);
    }
    await sleep(1_000);
  }
}

const ckb = (shannons) => Number(BigInt(shannons)) / 1e8;
const hex = (n) => `0x${BigInt(n).toString(16)}`;
const samePeer = (a, b) => a.replace(/^0x/, "").toLowerCase() === b.replace(/^0x/, "").toLowerCase();
const isWs = (addr) => /\/wss?(\/|$)/.test(addr);

/** Connects the fnn node to TaskFiber's node over TCP (fnn cannot dial the wss address browser nodes use). */
async function connectPlatform(platform) {
  const connected = async () => (await fnn("list_peers")).peers.some((p) => samePeer(p.pubkey, platform.nodeId));
  if (await connected()) return "already connected";
  const addr = dialArg ?? platform.dialAddrs.find((a) => !isWs(a));
  if (!addr) {
    throw new Error("TaskFiber lists only WebSocket addresses (for browser nodes), and fnn cannot dial wss: pass --dial with a TCP address of its node");
  }
  await fnn("connect_peer", { address: addr });
  for (let i = 0; i < 30; i++) {
    await sleep(1_000);
    if (await connected()) return `connected through ${addr}`;
  }
  throw new Error(`the fnn node could not connect to TaskFiber's node at ${addr}`);
}

/**
 * The payout channel, once qualified: TaskFiber's grant of the node's share (to the funding lock's address), then the
 * platform's channel, which the node accepts with that share. Skipped when a channel is ready already.
 */
async function ensureChannel() {
  const setup = () => api("GET", "/api/node/setup?purpose=worker");
  let view = await setup();
  if (view.channel.status === "ready") return `channel ready already (TaskFiber can pay ${ckb(view.channel.platformCanSend)} CKB into it)`;
  if (view.grantNeeded && view.grant?.status !== "confirmed") {
    const { grant } = await api("POST", "/api/node/grant", { purpose: "worker" });
    step(`grant of ${ckb(grant.amount)} CKB to the node's own address: ${grant.status}`);
    for (const end = Date.now() + 15 * 60_000; view.grant?.status !== "confirmed"; ) {
      if (view.grant?.status === "failed") throw new Error(`the grant failed: ${view.grant.error}`);
      if (Date.now() > end) throw new Error("the grant was not confirmed within 15 minutes");
      await sleep(5_000);
      view = await setup();
    }
    step(`grant confirmed on chain (tx ${view.grant.txHash.slice(0, 14)}…)`);
  }
  const { temporaryChannelId, peerShare } = await api("POST", "/api/node/channel", { purpose: "worker" });
  step(`TaskFiber's node opens a channel; the node accepts it with ${ckb(peerShare)} CKB of its own`);
  // The platform's open_channel can reach the node a moment after the API's answer (vendor hub-accept.ts).
  for (let attempt = 0; ; attempt++) {
    try {
      await fnn("accept_channel", { temporary_channel_id: temporaryChannelId, funding_amount: hex(peerShare) });
      break;
    } catch (e) {
      if (!/no channel with temp id/i.test(String(e.message)) || attempt >= 20) throw e;
      await sleep(1_500);
    }
  }
  const accepted = Date.now();
  for (const end = Date.now() + 20 * 60_000; view.channel.status !== "ready"; ) {
    if (Date.now() > end) throw new Error("the channel was not ready within 20 minutes");
    await sleep(5_000);
    view = await setup();
  }
  return `channel ready ${((Date.now() - accepted) / 1000).toFixed(0)} s after the accept (TaskFiber can pay ${ckb(view.channel.platformCanSend)} CKB into it)`;
}

const log = [];
let accountId = null;
try {
  await checkOllama(ollama, model);
  const platform = await api("GET", "/api/platform");
  const node = await fnn("node_info");

  // 1. The account, and the API key the agent works with.
  if (givenKey) {
    token = givenKey;
  } else {
    const session = await api("POST", "/api/session", { name: `AI worker · ${model} · API` });
    token = session.token;
    ({ key: token } = await api("POST", "/api/me/api-keys", { name: `AI worker (${model})` }));
  }
  const me = await api("GET", "/api/session");
  if (!me.account) throw new Error("the API key is not valid");
  accountId = me.account.id;
  step(`account ${accountId} ("${me.account.name}"), working with API key ${token.slice(0, 10)}…; model ${model}`);

  // 2. The wallet: TaskFiber's node as a peer, and the node registered with its funding lock (where a grant goes).
  step(`wallet: fnn node ${node.pubkey.slice(0, 12)}…, ${await connectPlatform(platform)}`);
  const lock = node.default_funding_lock_script;
  await api("POST", "/api/node", { nodeId: node.pubkey, kind: "external", fundingLock: { codeHash: lock.code_hash, hashType: lock.hash_type, args: lock.args } });
  void invoiceResponder();
  let channelReady = false;

  // The model picks a project and works there; when it fails a qualification or a project has no work left for it, it
  // goes back to the list and picks again, until it has done `batches` batches or no project is left.
  const done = new Set(); // projects it failed, or that refused it a batch
  let current = null;
  let n = 0;
  while (n < batches) {
    if (!current) {
      const { projects } = await api("GET", "/api/work/projects");
      const open = projects.filter(
        (p) => !done.has(p.id) && p.itemsForYou > 0 && (p.standing.status === "none" || p.standing.status === "active") && (!onlyProject || p.id === onlyProject),
      );
      if (open.length === 0) {
        step("no project left with work for this worker");
        break;
      }
      const project = await pickProject(open);
      step(`the model picked "${project.title}" (${project.taskType}, ${Number(BigInt(project.price)) / 1e8} CKB an item, ${project.itemsForYou} items${project.standing.status === "active" ? ", already qualified" : ""})`);
      if (project.standing.status === "none") {
        const { qualification } = await api("POST", `/api/work/projects/${project.id}/qualification`, { acceptSensitive: true });
        const answers = await labelItems(project, qualification.items);
        log.push({ kind: "qualification", project, answers });
        const { result } = await api("POST", `/api/work/projects/${project.id}/qualification/submit`, {
          answers: Object.fromEntries([...answers].map(([id, a]) => [id, a.value])),
        });
        if (!result.passed) {
          step(`not qualified: ${result.correct}/${result.total}; back to the project list`);
          done.add(project.id);
          continue;
        }
        step(`qualified: ${result.correct}/${result.total}, ${result.tier} trust`);
      }
      current = project;
    }
    if (!channelReady) {
      step(await ensureChannel());
      channelReady = true;
    }

    let batch;
    try {
      ({ batch } = await api("POST", `/api/work/projects/${current.id}/batch`));
    } catch (e) {
      step(`no batch on "${current.title}": ${e.message.replace(/^.*?: \d+ /, "")}; back to the project list`);
      done.add(current.id);
      current = null;
      continue;
    }
    n++;
    const answers = await labelItems(current, batch.items);
    log.push({ kind: `batch ${n}`, project: current, answers });
    const submitted = Date.now();
    const { result } = await api("POST", `/api/work/batches/${batch.id}/submit`, {
      answers: [...answers].map(([itemId, a]) => ({ itemId, value: a.value, ms: a.ms })),
    });
    if (result.status !== "passed") {
      step(`batch ${n} NOT PAID (${result.failure}): checks ${result.goldCorrect}/${result.goldTotal}, accuracy ${Math.round(result.accuracy * 100)}%`);
      if (result.blocked) {
        done.add(current.id);
        current = null;
      }
      continue;
    }
    let paid = null;
    for (const end = Date.now() + 5 * 60_000; Date.now() < end && !paid; ) {
      const { transfers } = await api("GET", "/api/me/earnings");
      paid = transfers.find((t) => t.id === result.payout.id && t.status === "paid") ?? null;
      if (!paid) await sleep(250);
    }
    if (!paid) throw new Error(`batch ${n} passed but its payout was not paid within 5 minutes`);
    step(`batch ${n} (${batch.items.length} items) PAID over Fiber ${((Date.now() - submitted) / 1000).toFixed(1)} s after submit: ${Number(BigInt(paid.amount)) / 1e8} CKB, checks ${result.goldCorrect}/${result.goldTotal}, accuracy ${Math.round(result.accuracy * 100)}%, ${result.tier} trust, payment ${paid.paymentHash.slice(0, 14)}…`);
  }
  const { earnings } = await api("GET", "/api/me/earnings");
  step(`paid to the AI worker's fnn node: ${Number(BigInt(earnings.paid)) / 1e8} CKB in ${earnings.payouts} payouts`);
} catch (e) {
  step(`FAILED: ${String(e.message ?? e).slice(0, 300)}`);
  process.exitCode = 1;
} finally {
  responding = false;
  printReport(log, model, accountId);
}
