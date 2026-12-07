/**
 * Test helper, testnet only: sends CKB from the local grant wallet (GRANT_WALLET_PRIVATE_KEY in .env.local) to an
 * address, as the faucet would. scripts/e2e/own-channel-flow.mjs uses it to give a browser node CKB of its own.
 *
 *   npx tsx scripts/e2e/send-ckb.ts <ckt1 address> <ckb>
 */
import { createContext } from "../../server/context";
import { SHANNONS_PER_CKB } from "../../server/domain/money";
import { readEnv } from "../../server/env";
import { loadEnvFiles } from "../lib/env";

async function main() {
  loadEnvFiles();
  process.env.TASKFIBER_QUIET_LOGS ??= "1";
  const [address, amount] = process.argv.slice(2);
  if (!address?.startsWith("ckt1") || !/^\d+$/.test(amount ?? "")) throw new Error("usage: send-ckb.ts <ckt1 testnet address> <whole ckb>");
  const ctx = createContext(readEnv());
  const { txHash } = await ctx.chain.sendGrants([{ address, amount: BigInt(amount!) * SHANNONS_PER_CKB }]);
  console.log(`sent ${amount} CKB to ${address.slice(0, 16)}…: ${txHash}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
