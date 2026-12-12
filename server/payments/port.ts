/**
 * What TaskFiber needs from the platform's Fiber node. Services and the engine use only this interface, so the real
 * adapter (FiberPayments, over fnn JSON-RPC) and the in-memory one (FakePayments) are interchangeable.
 *
 * Conventions: amounts are CKB shannons (bigint); payment hashes and preimages are 64 lowercase hex characters without
 * 0x; node ids are lowercase hex public keys without 0x; times are ms since the epoch.
 */

export type IncomingState = "Open" | "Received" | "Paid" | "Cancelled" | "Expired";
export type OutgoingState = "Created" | "Inflight" | "Success" | "Failed";
export type ChannelStatus = "opening" | "ready" | "closing" | "closed";

export interface InvoiceInfo {
  paymentHash: string;
  /** null when the invoice has no amount. */
  amount: bigint | null;
  network: string;
  /** The payee's node id when the invoice names it. */
  payee: string | null;
  /** null when it never expires. */
  expiresAt: number | null;
  /** True for a CKB invoice, false for a UDT one. */
  isCkb: boolean;
}

export interface OutgoingPayment {
  paymentHash: string;
  state: OutgoingState;
  /** Set once Success: the proof of payment. */
  preimage: string | null;
  /** Routing fee paid, shannons. */
  fee: bigint;
  error: string | null;
}

export interface PlatformChannel {
  channelId: string;
  peer: string;
  status: ChannelStatus;
  isCkb: boolean;
  localBalance: bigint;
  remoteBalance: bigint;
  /** The peer has not accepted the channel yet. */
  awaitingAccept: boolean;
}

export interface PaymentsPort {
  info(): Promise<{ nodeId: string; network: string; version: string }>;
  /** A regular invoice of the platform node for `amount` (the preimage is random and kept by the node). */
  createInvoice(args: { amount: bigint; description: string; expirySeconds: number }): Promise<{ invoice: string; paymentHash: string }>;
  /** The platform invoice's state; null when the node does not know the hash. */
  invoiceState(paymentHash: string): Promise<IncomingState | null>;
  /** Reads an invoice someone else made; throws an Error with a sentence for the user when it is not valid. */
  parseInvoice(invoice: string): Promise<InvoiceInfo>;
  /** Pays an invoice in one part; idempotent per payment hash. Resolves Failed when nothing was sent. */
  pay(args: { invoice: string; maxFee: bigint; tlcExpiryLimitMs: number }): Promise<OutgoingPayment>;
  /** null when the node never tried to pay that hash. */
  payment(paymentHash: string): Promise<OutgoingPayment | null>;
  /** The node has a live connection with `nodeId`. */
  isConnected(nodeId: string): Promise<boolean>;
  /** Starts opening a private CKB channel funded with `amount` to a connected peer. */
  openChannel(args: { peer: string; amount: bigint }): Promise<{ temporaryChannelId: string }>;
  /** Gives up a channel the peer never accepted. */
  abandonChannel(channelId: string): Promise<void>;
  /**
   * Closes a ready channel (shutdown_channel): cooperatively, which needs the peer online and nothing in flight, or by
   * force with this node's latest commitment (its own share comes back after the commitment delay).
   */
  closeChannel(channelId: string, opts: { force: boolean }): Promise<void>;
  /** Channels that are opening, ready or closing (with `peer` only, when given). */
  channels(peer?: string): Promise<PlatformChannel[]>;
}
