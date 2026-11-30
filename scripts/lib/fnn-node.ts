import { randomBytes } from "node:crypto";

/**
 * A minimal JSON-RPC client for fnn nodes that play a worker's or requester's own node in tests, the seed and the
 * simulator (the spike worker and requester nodes): payees and the payer. Methods and params follow the fnn v0.10.1 RPC reference (crates/fiber-lib/src/rpc/README.md at tag
 * v0.10.1): node_info, new_invoice, send_payment, get_payment, get_invoice, connect_peer. Quantities are 0x-hex.
 */
export class TestNode {
  private id = 1;
  constructor(readonly url: string) {}

  async call<T = Record<string, unknown>>(method: string, params?: object): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: this.id++, method, params: params === undefined ? [] : [params] }),
    });
    const json = (await res.json()) as { result?: T; error?: { message: string } };
    if (json.error) throw new Error(`${method}: ${json.error.message}`);
    return json.result as T;
  }

  async nodeId(): Promise<string> {
    const info = await this.call<{ pubkey: string }>("node_info");
    return info.pubkey.replace(/^0x/, "").toLowerCase();
  }

  /** A regular sha256 invoice for `amount` shannons on testnet (currency Fibt). */
  async invoice(amount: bigint, description: string, expirySeconds = 3_600): Promise<{ invoice: string; paymentHash: string }> {
    const r = await this.call<{ invoice_address: string; invoice: { data: { payment_hash: string } } }>("new_invoice", {
      amount: `0x${amount.toString(16)}`,
      currency: "Fibt",
      description,
      expiry: `0x${expirySeconds.toString(16)}`,
      payment_preimage: `0x${randomBytes(32).toString("hex")}`,
      hash_algorithm: "sha256",
    });
    return { invoice: r.invoice_address, paymentHash: r.invoice.data.payment_hash };
  }

  async invoiceStatus(paymentHash: string): Promise<string> {
    const r = await this.call<{ status: string }>("get_invoice", { payment_hash: paymentHash.startsWith("0x") ? paymentHash : `0x${paymentHash}` });
    return r.status;
  }

  /** Pays and waits until the payment is final. tlc_expiry_limit keeps the lock short (spike S2). */
  async pay(invoice: string, timeoutMs = 60_000): Promise<{ status: string; error?: string }> {
    const sent = await this.call<{ payment_hash: string; status: string }>("send_payment", { invoice, tlc_expiry_limit: `0x${(420 * 60_000).toString(16)}` });
    const end = Date.now() + timeoutMs;
    for (;;) {
      const p = await this.call<{ status: string; failed_error?: string }>("get_payment", { payment_hash: sent.payment_hash });
      if (p.status === "Success" || p.status === "Failed") return { status: p.status, error: p.failed_error };
      if (Date.now() > end) return { status: p.status, error: "timeout" };
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}
