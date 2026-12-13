import { randomBytes } from "node:crypto";
import { FiberRpcAdapter } from "../../vendor/ckbolt/hub/src/infrastructure/fiber/fiber-rpc.adapter";
import { FiberRpcClient } from "../../vendor/ckbolt/hub/src/infrastructure/fiber/fiber-rpc.client";
import type { CkbNetwork } from "../../vendor/ckbolt/hub/src/domain/types";
import type { FiberPaymentStatus } from "../../vendor/ckbolt/hub/src/application/ports/fiber.port";
import { currencyOfScript, udtScriptOf, type Currency } from "../domain/assets";
import type { InvoiceInfo, OutgoingPayment, PaymentsPort, PlatformChannel } from "./port";

/**
 * PaymentsPort over the platform's fnn v0.10.1 JSON-RPC, through CKBolt's vendored adapter
 * (vendor/ckbolt/hub/src/infrastructure/fiber/fiber-rpc.adapter.ts). The RPC methods it calls are those of the fnn
 * v0.10.1 RPC reference (crates/fiber-lib/src/rpc/README.md at tag v0.10.1): node_info, new_invoice, get_invoice,
 * parse_invoice, send_payment (with tlc_expiry_limit and max_fee_amount), get_payment, list_peers, open_channel,
 * abandon_channel, list_channels (plain and only_pending). Spikes S1–S5 exercised each of them on CKB testnet.
 */
export class FiberPayments implements PaymentsPort {
  private readonly adapter: FiberRpcAdapter;

  constructor(
    rpcUrl: string,
    private readonly network: CkbNetwork,
    timeoutMs = 15_000,
  ) {
    this.adapter = new FiberRpcAdapter(new FiberRpcClient({ url: rpcUrl, timeoutMs }), network);
  }

  async info() {
    const info = await this.adapter.getInfo();
    return { nodeId: info.nodeId, network: info.network, version: info.version };
  }

  async createInvoice(args: { amount: bigint; currency: Currency; description: string; expirySeconds: number }) {
    // A regular sha256 invoice: the node keeps the preimage and settles it on its own when paid.
    const preimage = randomBytes(32).toString("hex");
    const { currency, ...rest } = args;
    return this.adapter.createInvoice({ ...rest, preimage, udtTypeScript: udtScriptOf(currency) });
  }

  async invoiceState(paymentHash: string) {
    return (await this.adapter.getInvoice(paymentHash))?.state ?? null;
  }

  async parseInvoice(invoice: string): Promise<InvoiceInfo> {
    const parsed = await this.adapter.parseInvoice(invoice);
    return {
      paymentHash: parsed.paymentHash,
      amount: parsed.amount,
      network: parsed.network,
      payee: parsed.payee,
      expiresAt: parsed.expiresAt,
      currency: currencyOfScript(parsed.udtTypeScript),
    };
  }

  async pay(args: { invoice: string; maxFee: bigint; tlcExpiryLimitMs: number }) {
    return toOutgoing(await this.adapter.payInvoice({ invoice: args.invoice, maxFeeAmount: args.maxFee, tlcExpiryLimitMs: args.tlcExpiryLimitMs }));
  }

  async payment(paymentHash: string) {
    const status = await this.adapter.getPayment(paymentHash);
    return status && toOutgoing(status);
  }

  isConnected(nodeId: string) {
    return this.adapter.isConnected(nodeId);
  }

  openChannel(args: { peer: string; amount: bigint; currency: Currency }) {
    return this.adapter.openChannel({ peer: args.peer, fundingAmount: args.amount, udtTypeScript: udtScriptOf(args.currency), public: false });
  }

  abandonChannel(channelId: string) {
    return this.adapter.abandonChannel(channelId);
  }

  closeChannel(channelId: string, opts: { force: boolean }) {
    return opts.force ? this.adapter.forceCloseChannel(channelId) : this.adapter.closeChannel(channelId);
  }

  async channels(peer?: string): Promise<PlatformChannel[]> {
    const list = await this.adapter.listChannelDetails(peer);
    return list.map((c) => ({
      channelId: c.channelId,
      peer: c.peer,
      status: c.status,
      currency: currencyOfScript(c.udtTypeScript),
      localBalance: c.localBalance,
      remoteBalance: c.remoteBalance,
      awaitingAccept: c.awaitingAcceptSince !== undefined,
    }));
  }
}

const toOutgoing = (s: FiberPaymentStatus): OutgoingPayment => ({
  paymentHash: s.paymentHash,
  state: s.state,
  preimage: s.preimage,
  fee: s.fee,
  error: s.failedError,
});
