/**
 * The currencies a project can be priced and paid in: CKB, and RUSD (Stable++'s USD stablecoin, an xUDT on CKB testnet).
 * Both have 8 decimals, so an amount is a bigint of base units either way (shannons for CKB) and money.ts formats both.
 * The project's currency is chosen when it is created and never changes: its price, budget, refund and every payout are
 * in it, over a Fiber channel in it.
 *
 * RUSD's type script and cell dep are those of fnn v0.10.1's testnet config (deploy/fnn/testnet.yml, `udt_whitelist`),
 * the same as CKBolt's (vendor/ckbolt/web/lib/wallets/fiber-byo/constants.ts, TESTNET_RUSD).
 */

export type Currency = "CKB" | "RUSD";
export const CURRENCIES: readonly Currency[] = ["CKB", "RUSD"];
export const isCurrency = (v: unknown): v is Currency => v === "CKB" || v === "RUSD";

export interface UdtScript {
  codeHash: string;
  hashType: "type" | "data" | "data1" | "data2";
  args: string;
}

export const RUSD_TESTNET_SCRIPT: UdtScript = Object.freeze({
  codeHash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
  hashType: "type",
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
});

/** Stable++'s testnet faucet, where a node's address gets RUSD. */
export const RUSD_FAUCET_URL = "https://testnet0815.stablepp.xyz/";

/** The type script of a currency's channels and invoices; null for CKB. */
export const udtScriptOf = (currency: Currency): UdtScript | null => (currency === "RUSD" ? RUSD_TESTNET_SCRIPT : null);

const sameScript = (a: UdtScript, b: UdtScript): boolean =>
  a.codeHash.toLowerCase() === b.codeHash.toLowerCase() && a.hashType === b.hashType && a.args.toLowerCase() === b.args.toLowerCase();

/** The currency of a channel or invoice from its UDT type script (null: CKB); null for a token TaskFiber does not take. */
export function currencyOfScript(script: UdtScript | null | undefined): Currency | null {
  if (!script) return "CKB";
  return sameScript(script, RUSD_TESTNET_SCRIPT) ? "RUSD" : null;
}

/**
 * CKB each side of a channel locks as its reserve, never spendable off chain: 99 for a CKB channel (inside its share), and
 * for an RUSD channel the RUSD cell's occupied capacity, about 180 CKB, on top of the tokens (CKBolt's research,
 * fiber-browser-wallet.md 2.2; a node that accepts with 0 RUSD still brings it). So a node needs CKB on chain for an RUSD
 * channel even when it puts no RUSD in.
 */
export const UDT_RESERVE_CKB = 180;

/**
 * fnn accepts an RUSD channel by itself when the opener puts in at least this (`auto_accept_amount` in fnn's testnet
 * whitelist, which fiber-js bundles too): 10 RUSD. The platform's RUSD channels to workers put in more, so a worker's
 * node accepts them without a call; a requester's node opens its own with at least this, so the platform's node does.
 */
export const RUSD_AUTO_ACCEPT = 10n * 100_000_000n;

/** "a CKB", "an RUSD": for sentences such as "an RUSD channel". */
export const aCurrency = (currency: Currency): string => (currency === "RUSD" ? "an RUSD" : "a CKB");
