#!/usr/bin/env node
/**
 * The Fiber side of a local TaskFiber: three fnn v0.10.1 nodes on CKB testnet, a testnet wallet, and the two channels
 * the demo needs. Testnet only: the keys it makes hold testnet CKB, which has no value.
 *
 *   node scripts/local-nodes.mjs up               set everything up and start it (safe to run again)
 *   node scripts/local-nodes.mjs start [node]     start the nodes (or one: platform, worker, requester)
 *   node scripts/local-nodes.mjs stop [node]      stop them
 *   node scripts/local-nodes.mjs status           nodes, balances and channels
 *
 * `up` does, skipping what is done already:
 *   1. downloads fnn v0.10.1 for this computer from GitHub and checks its SHA-256 against the release's;
 *   2. makes the nodes and the wallet in ../taskfiber-local, next to the repository (or TASKFIBER_LOCAL_DIR): keys,
 *      node data and the app's database stay there, outside the repository, so `next dev` does not reload on writes;
 *   3. starts the nodes, with P2P on 127.0.0.1 only and nothing announced;
 *   4. claims 100,000 testnet CKB from the faucet (faucet.nervos.org) for the wallet and sends each node its share;
 *   5. opens two private channels: requester → platform (the demo requester funds projects through it) and
 *      platform → worker (the simulated workers are paid into it);
 *   6. writes .env.local, unless there is one.
 * People who work on the site get their grant and their channel from the app itself, not from this script.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ccc } from "@ckb-ccc/core";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL = resolve(process.env.TASKFIBER_LOCAL_DIR ?? join(ROOT, "..", "taskfiber-local"));

// fnn release assets and their SHA-256, from https://github.com/nervosnetwork/fiber/releases/tag/v0.10.1.
const FNN_VERSION = "v0.10.1";
const FNN_ASSETS = {
  "win32-x64": ["x86_64-windows", "d4830db4d73e398d20531a512590f1231c694e4d9d42e3fe882bfd0acb5241ac"],
  "linux-x64": ["x86_64-linux-portable", "a60206ba5f7056ba939cb889c9468f9892f9279c4e735ff3cdd555a692586bd7"],
  "linux-arm64": ["aarch64-linux-portable", "015241859f52abfd3d3c3debb4081f879b97fca73700ec007488c1468e34e06b"],
  "darwin-x64": ["x86_64-darwin-portable", "cf61e8023aca89d19b02a4a5d8faf328715501c9076a9cde7322c8402bf05be2"],
  "darwin-arm64": ["aarch64-darwin-portable", "8562ae74db9182412f1bc5032f490a061b63aae22d9ce9038d0bfed340f518c8"],
};

// The same ports the seed, the simulator and the tests use by default.
const NODES = {
  platform: { rpc: 8327, p2p: 8328 },
  worker: { rpc: 8337, p2p: 8338 },
  requester: { rpc: 8347, p2p: 8348 },
};

// Whole CKB each node gets from the wallet. The platform gets several cells: fnn funds a channel from one cell and
// cannot spend the change before it confirms, so each cell lets one more channel open at the same time. The worker
// node adds 100 CKB to a channel it accepts and must keep a 61 CKB change cell (docs/LESSONS.md F1).
const SHARES = { platform: Array(8).fill(1_250), requester: [1_500], worker: [200] };
const CHANNELS = [
  { from: "requester", to: "platform", ckb: 1_000 },
  { from: "platform", to: "worker", ckb: 1_000 },
];
const FAUCET = "https://faucet-api.nervos.org/claim_events";
const FAUCET_CLAIM = "100000";

const client = new ccc.ClientPublicTestnet();
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (n) => "0x" + BigInt(n).toString(16);
const shannons = (wholeCkb) => BigInt(wholeCkb) * 100_000_000n;
const fmt = (s) => (Number(BigInt(s)) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 8 });

/** Polls fn() until it answers something truthy; null after timeoutMs. Errors count as "not yet". */
async function waitFor(fn, timeoutMs, everyMs) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(everyMs);
  }
}

/* ---------------------------------------------------------------------------------------------------- fnn binary */

function findFnn(dir, depth = 0) {
  if (!existsSync(dir)) return null;
  const exe = join(dir, process.platform === "win32" ? "fnn.exe" : "fnn");
  const template = join(dir, "config", "testnet", "config.yml");
  if (existsSync(exe) && existsSync(template)) return { exe, template };
  if (depth >= 2) return null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const found = e.isDirectory() ? findFnn(join(dir, e.name), depth + 1) : null;
    if (found) return found;
  }
  return null;
}

async function ensureFnn() {
  const dir = join(LOCAL, "fnn");
  const found = findFnn(dir);
  if (found) return found;
  const asset = FNN_ASSETS[`${process.platform}-${process.arch}`];
  if (!asset) {
    throw new Error(
      `fnn ${FNN_VERSION} has no build for ${process.platform}-${process.arch}. Unpack one from ` +
        `https://github.com/nervosnetwork/fiber/releases into ${dir} and run this again.`,
    );
  }
  const name = `fnn_${FNN_VERSION}-${asset[0]}.tar.gz`;
  log(`fnn: downloading ${name} from GitHub …`);
  const res = await fetch(`https://github.com/nervosnetwork/fiber/releases/download/${FNN_VERSION}/${name}`);
  if (!res.ok) throw new Error(`fnn download: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (sha !== asset[1]) throw new Error(`${name}: SHA-256 ${sha} is not the release's ${asset[1]}; not using it`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), bytes);
  // A relative file name and cwd: GNU tar would read "C:\..." as a remote host.
  execFileSync("tar", ["-xzf", name], { cwd: dir, stdio: "inherit" });
  rmSync(join(dir, name));
  const fnn = findFnn(dir);
  if (!fnn) throw new Error(`${name} has no fnn binary with config/testnet/config.yml`);
  log(`fnn: ${fnn.exe} (SHA-256 checked)`);
  return fnn;
}

/* --------------------------------------------------------------------------------------------- nodes and wallet */

const nodeDir = (name) => join(LOCAL, "nodes", name);
const metaFile = (name) => join(nodeDir(name), "meta.json");
const readMeta = (name) => (existsSync(metaFile(name)) ? JSON.parse(readFileSync(metaFile(name), "utf8")) : {});
const writeMeta = (name, patch) => writeFileSync(metaFile(name), JSON.stringify({ ...readMeta(name), ...patch }, null, 2));
const pick = (only) => {
  if (only && !NODES[only]) throw new Error(`no node "${only}" (platform, worker, requester)`);
  return only ? [only] : Object.keys(NODES);
};

async function makeNodes(template) {
  const base = readFileSync(template, "utf8");
  for (const [name, { rpc, p2p }] of Object.entries(NODES)) {
    const dir = nodeDir(name);
    mkdirSync(join(dir, "ckb"), { recursive: true });
    if (!existsSync(join(dir, "ckb", "key"))) {
      const key = randomBytes(32).toString("hex");
      writeFileSync(join(dir, "ckb", "key"), key + "\n", { mode: 0o600 });
      // fnn encrypts ckb/key with the password when it starts, so keep the key's lock args (its funding address) now.
      const { script } = await new ccc.SignerCkbPrivateKey(client, "0x" + key).getAddressObjSecp256k1();
      writeMeta(name, { password: randomBytes(24).toString("hex"), lockArgs: script.args });
      log(`${name}: new node in ${dir}`);
    }
    const config = base
      .replace('listening_addr: "/ip4/0.0.0.0/tcp/8228"', `listening_addr: "/ip4/127.0.0.1/tcp/${p2p}"`)
      .replace("announce_listening_addr: true", "announce_listening_addr: false")
      .replace('# announced_node_name: "my-fiber-node"', `announced_node_name: "taskfiber-local-${name}"`)
      .replace('listening_addr: "127.0.0.1:8227"', `listening_addr: "127.0.0.1:${rpc}"`);
    if (!config.includes(`tcp/${p2p}"`) || !config.includes(`127.0.0.1:${rpc}"`)) {
      throw new Error(`fnn's config/testnet/config.yml is not the one this script knows; check ${name}'s config.yml`);
    }
    writeFileSync(join(dir, "config.yml"), config);
  }
}

function walletSigner() {
  const file = join(LOCAL, "wallet.json");
  if (!existsSync(file)) {
    mkdirSync(LOCAL, { recursive: true });
    writeFileSync(file, JSON.stringify({ privateKey: "0x" + randomBytes(32).toString("hex") }), { mode: 0o600 });
  }
  return new ccc.SignerCkbPrivateKey(client, JSON.parse(readFileSync(file, "utf8")).privateKey);
}

const address = (lock) => ccc.Address.fromScript(lock, client).toString();
const scriptOf = (l) => ccc.Script.from({ codeHash: l.code_hash, hashType: l.hash_type, args: l.args });

/* ---------------------------------------------------------------------------------------------------- node RPC */

let rpcId = 1;
async function rpc(name, method, params) {
  const res = await fetch(`http://127.0.0.1:${NODES[name].rpc}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params: params === undefined ? [] : [params] }),
    signal: AbortSignal.timeout(30_000),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${name} ${method}: ${json.error.message}`);
  return json.result;
}

const nodeInfo = (name) => rpc(name, "node_info").catch(() => null);

/** The node answering on this node's port must be ours (its funding lock comes from our key), not another fnn. */
function assertOurs(name, info) {
  if (info.default_funding_lock_script.args !== readMeta(name).lockArgs) {
    throw new Error(`another fnn node answers on 127.0.0.1:${NODES[name].rpc}, not this ${name} node; stop it first`);
  }
}

/** fnn logs "peer id PeerId(Qm…)" when it starts; nodes that announce no address have no other place to read it. */
function peerId(name) {
  const text = readFileSync(join(nodeDir(name), "fnn.out.log"), "utf8");
  const all = [...text.matchAll(/peer id PeerId\((Qm[1-9A-HJ-NP-Za-km-z]+)\)/g)];
  if (!all.length) throw new Error(`no peer id in ${name}'s fnn.out.log yet`);
  return all.at(-1)[1];
}

async function start(only) {
  const fnn = findFnn(join(LOCAL, "fnn"));
  if (!fnn) throw new Error("no fnn yet: run `node scripts/local-nodes.mjs up` first");
  for (const name of pick(only)) {
    const running = await nodeInfo(name);
    if (running) {
      await assertOurs(name, running);
      log(`${name}: running`);
      continue;
    }
    const dir = nodeDir(name);
    const out = openSync(join(dir, "fnn.out.log"), "a");
    const err = openSync(join(dir, "fnn.err.log"), "a");
    const child = spawn(fnn.exe, ["-c", join(dir, "config.yml"), "-d", dir], {
      detached: true,
      windowsHide: true,
      stdio: ["ignore", out, err],
      env: { ...process.env, FIBER_SECRET_KEY_PASSWORD: readMeta(name).password, RUST_LOG: "info" },
    });
    child.unref();
    writeMeta(name, { pid: child.pid });
    const info = await waitFor(() => nodeInfo(name), 90_000, 1_000);
    if (!info) throw new Error(`${name} did not start; see ${join(dir, "fnn.err.log")}`);
    await assertOurs(name, info);
    await waitFor(async () => peerId(name), 30_000, 500);
    log(`${name}: started (pid ${child.pid}, RPC 127.0.0.1:${NODES[name].rpc}, P2P 127.0.0.1:${NODES[name].p2p})`);
  }
}

async function stop(only) {
  for (const name of pick(only)) {
    const info = await nodeInfo(name);
    if (!info) {
      log(`${name}: not running`);
      continue;
    }
    await assertOurs(name, info);
    const { pid } = readMeta(name);
    if (!pid) {
      log(`${name}: running, but not started by this script; stop it yourself`);
      continue;
    }
    try {
      process.kill(pid);
    } catch {
      // Already gone.
    }
    const stopped = await waitFor(async () => !(await nodeInfo(name)), 30_000, 500);
    writeMeta(name, { pid: null });
    log(stopped ? `${name}: stopped` : `${name}: asked to stop (pid ${pid}); it still answers`);
  }
}

/* ------------------------------------------------------------------------------------------- funds and channels */

async function fund() {
  const todo = Object.keys(NODES).filter((n) => !readMeta(n).funded);
  if (!todo.length) return log("funds: the nodes have theirs");
  const wallet = walletSigner();
  const walletAddr = await wallet.getRecommendedAddressObj();
  const outputs = [];
  for (const name of todo) {
    const lock = scriptOf((await rpc(name, "node_info")).default_funding_lock_script);
    for (const ckb of SHARES[name]) outputs.push({ lock, capacity: shannons(ckb) });
  }
  const need = outputs.reduce((s, o) => s + o.capacity, 0n) + shannons(1_000);
  if (BigInt(await client.getBalanceSingle(walletAddr.script)) < need) {
    log(`wallet ${walletAddr.toString()}: claiming ${Number(FAUCET_CLAIM).toLocaleString("en-US")} testnet CKB from the faucet …`);
    const res = await fetch(FAUCET, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claim_event: { address_hash: walletAddr.toString(), amount: FAUCET_CLAIM } }),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 200);
      throw new Error(`the faucet answered ${res.status} (${body}). Claim at https://faucet.nervos.org for ${walletAddr.toString()}, then run this again.`);
    }
    log("wallet: waiting for the faucet's transaction (usually 1–5 minutes) …");
    const paid = await waitFor(async () => BigInt(await client.getBalanceSingle(walletAddr.script)) >= need, 20 * 60_000, 10_000);
    if (!paid) throw new Error(`the faucet has not paid ${walletAddr.toString()} yet; run this again in a few minutes`);
  }
  const tx = ccc.Transaction.from({ outputs });
  await tx.completeInputsByCapacity(wallet);
  await tx.completeFeeBy(wallet, 1000);
  const hash = await wallet.sendTransaction(tx);
  log(`funds: sent ${todo.map((n) => `${n} ${SHARES[n].reduce((a, b) => a + b, 0).toLocaleString("en-US")} CKB`).join(", ")}; waiting for ${hash} …`);
  const committed = await waitFor(async () => String((await client.getTransaction(hash))?.status) === "committed", 15 * 60_000, 5_000);
  if (!committed) throw new Error(`${hash} is not committed after 15 minutes; run this again later`);
  for (const name of todo) writeMeta(name, { funded: hash });
  log("funds: committed");
}

const channelsOf = async (from, pubkey, onlyPending = false) =>
  (await rpc(from, "list_channels", onlyPending ? { pubkey, only_pending: true } : { pubkey })).channels;
const isReady = (c) => ["ChannelReady", "CHANNEL_READY"].includes(c.state?.state_name);

async function connect(from, to, toPub) {
  if ((await rpc(from, "list_peers")).peers.some((p) => p.pubkey === toPub)) return;
  await rpc(from, "connect_peer", { address: `/ip4/127.0.0.1/tcp/${NODES[to].p2p}/p2p/${peerId(to)}` });
  const ok = await waitFor(async () => (await rpc(from, "list_peers")).peers.some((p) => p.pubkey === toPub), 60_000, 1_000);
  if (!ok) throw new Error(`${from} could not connect to ${to}`);
}

async function channels() {
  const waiting = [];
  for (const { from, to, ckb } of CHANNELS) {
    const toPub = (await rpc(to, "node_info")).pubkey;
    if ((await channelsOf(from, toPub)).some(isReady)) {
      log(`channel ${from} → ${to}: ready`);
      continue;
    }
    await connect(from, to, toPub);
    const before = new Set((await channelsOf(from, toPub, true)).map((c) => c.channel_id));
    const inProgress = (await channelsOf(from, toPub, true)).some((c) => !c.failure_detail);
    if (!inProgress) await rpc(from, "open_channel", { pubkey: toPub, funding_amount: hex(shannons(ckb)), public: false });
    log(`channel ${from} → ${to}: opening ${ckb.toLocaleString("en-US")} CKB (1–3 minutes) …`);
    waiting.push({ from, to, toPub, before });
  }
  for (const { from, to, toPub, before } of waiting) {
    const result = await waitFor(
      async () => {
        if ((await channelsOf(from, toPub)).some(isReady)) return "ready";
        const failed = (await channelsOf(from, toPub, true)).find((c) => c.failure_detail && !before.has(c.channel_id));
        return failed ? `failed: ${failed.failure_detail}` : null;
      },
      15 * 60_000,
      3_000,
    );
    if (result !== "ready") throw new Error(`channel ${from} → ${to}: ${result ?? "not ready after 15 minutes"}`);
    log(`channel ${from} → ${to}: ready`);
  }
}

/* ---------------------------------------------------------------------------------------------------- .env.local */

function writeEnv() {
  const file = join(ROOT, ".env.local");
  const values = {
    DATABASE_PATH: join(LOCAL, "taskfiber.db").replaceAll("\\", "/"),
    PAYMENTS_DRIVER: "fiber",
    FIBER_RPC_URL: `http://127.0.0.1:${NODES.platform.rpc}`,
    PLATFORM_DIAL_ADDRS: `/ip4/127.0.0.1/tcp/${NODES.platform.p2p}/ws/p2p/${peerId("platform")}`,
    CKB_RPC_URL: "https://testnet.ckbapp.dev/",
    GRANT_WALLET_PRIVATE_KEY: JSON.parse(readFileSync(join(LOCAL, "wallet.json"), "utf8")).privateKey,
    ADMIN_TOKEN: randomBytes(24).toString("hex"),
    DEMO_LOGIN: "true",
  };
  if (existsSync(file)) {
    log(".env.local: kept yours. This setup's values (the wallet key is in " + join(LOCAL, "wallet.json") + "):");
    for (const [k, v] of Object.entries(values)) if (k !== "GRANT_WALLET_PRIVATE_KEY" && k !== "ADMIN_TOKEN") log(`  ${k}=${v}`);
    return;
  }
  const text = [
    `# Written by scripts/local-nodes.mjs on ${new Date().toISOString().slice(0, 10)}. CKB testnet only. Git ignores this file.`,
    ...Object.entries(values).map(([k, v]) => `${k}=${v}`),
    "",
  ].join("\n");
  writeFileSync(file, text, { mode: 0o600 });
  log(`.env.local: written (the operator page /admin takes ADMIN_TOKEN=${values.ADMIN_TOKEN})`);
}

/* ------------------------------------------------------------------------------------------------------- status */

async function status() {
  if (existsSync(join(LOCAL, "wallet.json"))) {
    const w = await walletSigner().getRecommendedAddressObj();
    log(`wallet     ${w.toString()}  ${fmt(await client.getBalanceSingle(w.script))} CKB`);
  }
  for (const name of Object.keys(NODES)) {
    const info = await nodeInfo(name);
    if (!info) {
      log(`${name.padEnd(10)} stopped`);
      continue;
    }
    const lock = scriptOf(info.default_funding_lock_script);
    const onChain = fmt(await client.getBalanceSingle(lock));
    const chans = (await rpc(name, "list_channels", {})).channels;
    const desc = chans.map((c) => `${c.state?.state_name} ${fmt(c.local_balance)}/${fmt(c.remote_balance)}`).join(", ") || "none";
    log(`${name.padEnd(10)} running  ${address(lock)}  ${onChain} CKB on chain; channels (ours/theirs): ${desc}`);
  }
}

/* --------------------------------------------------------------------------------------------------------- main */

async function up() {
  log(`local Fiber setup in ${LOCAL} (CKB testnet)`);
  const fnn = await ensureFnn();
  await makeNodes(fnn.template);
  walletSigner();
  await start();
  await fund();
  await channels();
  writeEnv();
  log("\nDone. Next: `npm run dev` (http://localhost:3200), then `npm run seed` and `npm run simulate`.");
  log("Stop the nodes with `node scripts/local-nodes.mjs stop`; `up` or `start` starts them again.");
}

const [cmd, arg] = process.argv.slice(2);
const commands = { up, start: () => start(arg), stop: () => stop(arg), status };
if (!commands[cmd]) {
  log("usage: node scripts/local-nodes.mjs up | start [node] | stop [node] | status");
  process.exit(1);
}
try {
  await commands[cmd]();
  process.exit(0);
} catch (e) {
  console.error(`\n${e.message}`);
  process.exit(1);
}
