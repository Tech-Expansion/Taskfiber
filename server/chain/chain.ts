import { ccc } from "@ckb-ccc/core";

/** A CKB script in JSON form, hex fields 0x-prefixed (the browser node's funding lock, from node_info). */
export interface LockScript {
  codeHash: string;
  hashType: "type" | "data" | "data1" | "data2";
  args: string;
}

export type TxState = "pending" | "committed" | "rejected" | "unknown";

/** What TaskFiber needs from CKB itself: addresses, balances, and the grant wallet's transfers. */
export interface ChainPort {
  /** The testnet address of a lock script. */
  addressOf(lock: LockScript): Promise<string>;
  /** CKB in plain cells (no type, no data) under the address's lock, shannons: what fnn can fund a channel with. */
  balanceOf(address: string): Promise<bigint>;
  /** Tokens of the UDT `type` in cells under the address's lock, in base units (an RUSD channel's share). */
  udtBalanceOf(address: string, type: LockScript): Promise<bigint>;
  /** One transaction paying each address its amount from the grant wallet. */
  sendGrants(outputs: readonly { address: string; amount: bigint }[]): Promise<{ txHash: string }>;
  txState(txHash: string): Promise<TxState>;
  /** The grant wallet's address and plain-cell balance. */
  wallet(): Promise<{ address: string; balance: bigint }>;
}

/** Fee rate for grant transactions, shannons per 1000 bytes (CKB's usual minimum). */
const FEE_RATE = 1_000;

/**
 * ChainPort over CKB testnet with CCC (@ckb-ccc/core, MIT): the public testnet RPC with indexer by default, or the URL
 * given. The grant wallet signs with a secp256k1 key from the environment (GRANT_WALLET_PRIVATE_KEY, testnet only).
 */
export class CccChain implements ChainPort {
  private readonly client: ccc.Client;
  private readonly signer: ccc.SignerCkbPrivateKey | null;

  constructor(rpcUrl: string | undefined, grantKey: string | undefined) {
    this.client = new ccc.ClientPublicTestnet(rpcUrl ? { url: rpcUrl } : undefined);
    this.signer = grantKey ? new ccc.SignerCkbPrivateKey(this.client, grantKey) : null;
  }

  async addressOf(lock: LockScript): Promise<string> {
    return ccc.Address.fromScript(lock, this.client).toString();
  }

  async balanceOf(address: string): Promise<bigint> {
    const { script } = await ccc.Address.fromString(address, this.client);
    return BigInt(await this.client.getBalanceSingle(script));
  }

  async udtBalanceOf(address: string, type: LockScript): Promise<bigint> {
    const { script } = await ccc.Address.fromString(address, this.client);
    let total = 0n;
    for await (const cell of this.client.findCellsByLock(script, type, true)) total += ccc.udtBalanceFrom(cell.outputData);
    return total;
  }

  async sendGrants(outputs: readonly { address: string; amount: bigint }[]): Promise<{ txHash: string }> {
    const signer = this.requireSigner();
    const resolved = await Promise.all(
      outputs.map(async (o) => ({ lock: (await ccc.Address.fromString(o.address, this.client)).script, capacity: o.amount })),
    );
    const tx = ccc.Transaction.from({ outputs: resolved });
    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer, FEE_RATE);
    const txHash = await signer.sendTransaction(tx);
    return { txHash };
  }

  async txState(txHash: string): Promise<TxState> {
    const response = await this.client.getTransaction(txHash);
    if (!response) return "unknown";
    const status = String(response.status);
    if (status === "committed") return "committed";
    if (status === "rejected") return "rejected";
    if (status === "pending" || status === "proposed") return "pending";
    return "unknown";
  }

  async wallet(): Promise<{ address: string; balance: bigint }> {
    const signer = this.requireSigner();
    const { script } = await signer.getRecommendedAddressObj();
    const address = (await signer.getRecommendedAddressObj()).toString();
    return { address, balance: BigInt(await this.client.getBalanceSingle(script)) };
  }

  private requireSigner(): ccc.SignerCkbPrivateKey {
    if (!this.signer) throw new Error("GRANT_WALLET_PRIVATE_KEY is not set: the platform cannot send grants");
    return this.signer;
  }
}
