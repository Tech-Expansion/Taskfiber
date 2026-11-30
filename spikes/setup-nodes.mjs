// PREP-WEEK SPIKE CODE (2026-11-30). Not product code.
//
// Creates two local fnn v0.10.1 testnet nodes under spikes/_nodes/{platform,worker} (git-ignored):
// a random CKB key (ckb/key: 64 hex chars, no 0x, per fiber README "How to run"), a random key password
// (FIBER_SECRET_KEY_PASSWORD), and config.yml derived from the release's config/testnet/config.yml with
// local ports, P2P bound to 127.0.0.1 and nothing announced. Idempotent: never overwrites an existing key.

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NODES, NODES_DIR } from "./lib/rpc.mjs";

const template = readFileSync(join(NODES_DIR, "..", "_bin", "fnn", "config", "testnet", "config.yml"), "utf8");

for (const [name, { rpc, p2pPort }] of Object.entries(NODES)) {
  const dir = join(NODES_DIR, name);
  mkdirSync(join(dir, "ckb"), { recursive: true });
  const keyPath = join(dir, "ckb", "key");
  const metaPath = join(dir, "meta.json");
  if (!existsSync(keyPath)) {
    writeFileSync(keyPath, randomBytes(32).toString("hex") + "\n");
    writeFileSync(metaPath, JSON.stringify({ name, password: randomBytes(24).toString("hex") }, null, 2));
  }
  const rpcAddr = new URL(rpc).host;
  const config = template
    .replace('listening_addr: "/ip4/0.0.0.0/tcp/8228"', `listening_addr: "/ip4/127.0.0.1/tcp/${p2pPort}"`)
    .replace("announce_listening_addr: true", "announce_listening_addr: false")
    .replace('# announced_node_name: "my-fiber-node"', `announced_node_name: "taskfiber-spike-${name}"`)
    .replace('listening_addr: "127.0.0.1:8227"', `listening_addr: "${rpcAddr}"`);
  if (!config.includes(`tcp/${p2pPort}`) || !config.includes(rpcAddr)) throw new Error(`template changed; check ${name} config`);
  writeFileSync(join(dir, "config.yml"), config);
  console.log(`${name}: ${dir} (rpc ${rpcAddr}, p2p 127.0.0.1:${p2pPort})`);
}
