import { randomBytes } from "node:crypto";
import type { ChainPort, LockScript, TxState } from "./chain";

/** An in-memory CKB for unit tests and UI work without a chain. Addresses are "ckt-fake-<args>"; nothing is real. */
export class FakeChain implements ChainPort {
  readonly balances = new Map<string, bigint>();
  /** RUSD (any UDT the test asks about) by address. */
  readonly udtBalances = new Map<string, bigint>();
  readonly txs = new Map<string, TxState>();
  readonly sent: { address: string; amount: bigint }[][] = [];
  walletBalance = 1_000_000n * 100_000_000n;
  /** Transactions confirm when the test says so (confirmAll), not on their own. */
  autoConfirm = false;

  async addressOf(lock: LockScript) {
    return `ckt-fake-${lock.args.replace(/^0x/, "")}`;
  }

  async balanceOf(address: string) {
    return this.balances.get(address) ?? 0n;
  }

  async udtBalanceOf(address: string) {
    return this.udtBalances.get(address) ?? 0n;
  }

  async sendGrants(outputs: readonly { address: string; amount: bigint }[]) {
    const txHash = "0x" + randomBytes(32).toString("hex");
    this.sent.push(outputs.map((o) => ({ ...o })));
    this.txs.set(txHash, this.autoConfirm ? "committed" : "pending");
    for (const o of outputs) {
      this.balances.set(o.address, (this.balances.get(o.address) ?? 0n) + o.amount);
      this.walletBalance -= o.amount;
    }
    return { txHash };
  }

  async txState(txHash: string) {
    return this.txs.get(txHash) ?? "unknown";
  }

  confirmAll(): void {
    for (const [hash, state] of this.txs) if (state === "pending") this.txs.set(hash, "committed");
  }

  async wallet() {
    return { address: "ckt-fake-grant-wallet", balance: this.walletBalance };
  }
}
