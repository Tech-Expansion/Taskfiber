import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.mts";

/** Integration tests against real fnn nodes on CKB testnet (the spike nodes). They move testnet CKB. */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: ["tests/testnet/**/*.test.ts"],
      testTimeout: 15 * 60_000,
      hookTimeout: 15 * 60_000,
      fileParallelism: false,
    },
  }),
);
