import { createHash, randomBytes } from "node:crypto";
import type { IncomingState, InvoiceInfo, OutgoingPayment, PaymentsPort, PlatformChannel } from "./port";

/**
 * An in-memory platform node for unit tests and for working on the UI without fnn (PAYMENTS_DRIVER=fake). It keeps the
 * port's contract: idempotent payments per hash, Failed when the payee is not connected, a preimage that hashes to the
 * payment hash. Nothing here touches a network. Clearly not real: every invoice starts with "fibt-fake-".
 */
export class FakePayments implements PaymentsPort {
  readonly nodeId = "02" + "f".repeat(64);
  readonly connected = new Set<string>();
  /** Invoices of the platform node, by payment hash. */
  readonly platformInvoices = new Map<string, { amount: bigint; state: IncomingState; expiresAt: number }>();
  /** Invoices of other nodes (payees), by invoice string. */
  private readonly payeeInvoices = new Map<string, { hash: string; preimage: string; amount: bigint; payee: string; expiresAt: number; namesPayee: boolean }>();
  readonly payments = new Map<string, OutgoingPayment>();
  readonly channelList: PlatformChannel[] = [];
  /** The next N payments fail with this error (a test's way to make a payment fail mid-batch). */
  failNext = 0;
  failError = "fake: payment failed";

  constructor(private readonly now: () => number = Date.now) {}

  async info() {
    return { nodeId: this.nodeId, network: "testnet", version: "fake" };
  }

  async createInvoice(args: { amount: bigint; description: string; expirySeconds: number }) {
    const preimage = randomBytes(32).toString("hex");
    const paymentHash = sha256Hex(preimage);
    this.platformInvoices.set(paymentHash, { amount: args.amount, state: "Open", expiresAt: this.now() + args.expirySeconds * 1000 });
    return { invoice: `fibt-fake-platform-${paymentHash}`, paymentHash };
  }

  async invoiceState(paymentHash: string) {
    const inv = this.platformInvoices.get(paymentHash);
    if (!inv) return null;
    if (inv.state === "Open" && this.now() > inv.expiresAt) return "Expired";
    return inv.state;
  }

  /** Test helper: someone paid the platform's invoice. */
  markPlatformInvoicePaid(paymentHash: string): void {
    const inv = this.platformInvoices.get(paymentHash);
    if (!inv) throw new Error(`no platform invoice ${paymentHash}`);
    inv.state = "Paid";
  }

  /** Test helper: an invoice made by `payee`'s node (`namesPayee: false`: one without the payee attribute). */
  payeeInvoice(payee: string, amount: bigint, expiresInMs = 3_600_000, namesPayee = true): string {
    const preimage = randomBytes(32).toString("hex");
    const hash = sha256Hex(preimage);
    const invoice = `fibt-fake-${hash}`;
    this.payeeInvoices.set(invoice, { hash, preimage, amount, payee, expiresAt: this.now() + expiresInMs, namesPayee });
    return invoice;
  }

  async parseInvoice(invoice: string): Promise<InvoiceInfo> {
    const inv = this.payeeInvoices.get(invoice);
    if (!inv) throw new Error("This is not a valid Fiber invoice.");
    return { paymentHash: inv.hash, amount: inv.amount, network: "testnet", payee: inv.namesPayee ? inv.payee : null, expiresAt: inv.expiresAt, isCkb: true };
  }

  async pay(args: { invoice: string; maxFee: bigint; tlcExpiryLimitMs: number }): Promise<OutgoingPayment> {
    const inv = this.payeeInvoices.get(args.invoice);
    if (!inv) throw new Error("This is not a valid Fiber invoice.");
    const existing = this.payments.get(inv.hash);
    if (existing && existing.state !== "Failed") return existing;
    let result: OutgoingPayment;
    if (this.failNext > 0) {
      this.failNext--;
      result = { paymentHash: inv.hash, state: "Failed", preimage: null, fee: 0n, error: this.failError };
    } else if (!this.connected.has(inv.payee)) {
      result = { paymentHash: inv.hash, state: "Failed", preimage: null, fee: 0n, error: "Failed to build route: no path found" };
    } else {
      result = { paymentHash: inv.hash, state: "Success", preimage: inv.preimage, fee: 0n, error: null };
    }
    this.payments.set(inv.hash, result);
    return result;
  }

  async payment(paymentHash: string) {
    return this.payments.get(paymentHash) ?? null;
  }

  async isConnected(nodeId: string) {
    return this.connected.has(nodeId);
  }

  async openChannel(args: { peer: string; amount: bigint }) {
    if (!this.connected.has(args.peer)) throw new Error("fake: peer not connected");
    const temporaryChannelId = "0x" + randomBytes(32).toString("hex");
    this.channelList.push({
      channelId: temporaryChannelId,
      peer: args.peer,
      status: "opening",
      isCkb: true,
      localBalance: args.amount,
      remoteBalance: 0n,
      awaitingAccept: true,
    });
    return { temporaryChannelId };
  }

  /** Test helper: the peer accepted (and the funding confirmed). */
  readyChannel(temporaryChannelId: string, peerAmount = 0n): void {
    const ch = this.channelList.find((c) => c.channelId === temporaryChannelId);
    if (!ch) throw new Error(`no channel ${temporaryChannelId}`);
    ch.status = "ready";
    ch.awaitingAccept = false;
    ch.remoteBalance = peerAmount;
  }

  async abandonChannel(channelId: string) {
    const i = this.channelList.findIndex((c) => c.channelId === channelId);
    if (i >= 0) this.channelList.splice(i, 1);
  }

  /** Like fnn: a cooperative close needs the peer connected; the channel then lists as closing. */
  async closeChannel(channelId: string, opts: { force: boolean }) {
    const ch = this.channelList.find((c) => c.channelId === channelId);
    if (!ch || ch.status !== "ready") throw new Error(`fake: no ready channel ${channelId}`);
    if (!opts.force && !this.connected.has(ch.peer)) throw new Error("fake: peer not connected");
    ch.status = "closing";
  }

  async channels(peer?: string) {
    return this.channelList.filter((c) => peer === undefined || c.peer === peer).map((c) => ({ ...c }));
  }
}

export const sha256Hex = (hex: string): string => createHash("sha256").update(Buffer.from(hex, "hex")).digest("hex");
