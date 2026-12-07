import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

/**
 * Integration tests against real fnn nodes on CKB testnet, the ones `node scripts/local-nodes.mjs up` sets up. They move
 * testnet CKB. Same aliases as vitest.config.mts, only tests/testnet.
 */
export default defineConfig({
  resolve: {
    alias: [
      { find: /^~\//, replacement: `${root}` },
      { find: /^@\//, replacement: `${root}vendor/ckbolt/web/` },
    ],
  },
  test: {
    include: ["tests/testnet/**/*.test.ts"],
    environment: "node",
    env: { TASKFIBER_QUIET_LOGS: "1" },
    testTimeout: 15 * 60_000,
    hookTimeout: 15 * 60_000,
    fileParallelism: false,
  },
});
