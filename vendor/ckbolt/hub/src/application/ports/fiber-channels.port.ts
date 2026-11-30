import type { FiberChannel, FiberPort } from "./fiber.port";

/**
 * What the hub needs from its Fiber node to close the inbound channels nobody uses (application/fiber-node,
 * InboundIdleCloseService; docs/mainnet-design.md section 2): every channel with the balances a payment changes, whether
 * a peer is connected, and a cooperative or a forced close. Implemented over JSON-RPC by the same adapter as FiberPort
 * (src/infrastructure/fiber), so it is the same node; see docs/research/fiber-node.md section 2.3 for the RPCs.
 *
 * Errors as FiberPort: an unreachable node, an unknown outcome or an answer the hub cannot read (a TLC balance missing
 * included) throws a 503 `upstream_unavailable` HubError, and a JSON-RPC error the node answers with (a close it refuses)
 * a plain Error.
 */

/** A channel as listed (FiberChannel), with what tells whether a payment has crossed it since it was last read. */
export interface FiberChannelActivity extends FiberChannel {
  /** What this node has offered in TLCs not resolved yet (list_channels `offered_tlc_balance`), base units. */
  offeredTlcBalance: bigint;
  /** What the peer has offered this node in TLCs not resolved yet (list_channels `received_tlc_balance`), base units. */
  receivedTlcBalance: bigint;
  /**
   * TLCs on the channel either way whose removal is not acknowledged yet (list_channels `pending_tlcs` in any state but
   * RemoveAckConfirmed, which fnn keeps listing for a failed TLC until the channel's next update).
   */
  pendingTlcCount: number;
  /** When the channel was made, ms since the epoch (list_channels `created_at`); null when fnn does not say. */
  createdAt: number | null;
}

export interface FiberChannelsPort extends Pick<FiberPort, "isConnected" | "forceCloseChannel"> {
  /** Every channel that is not closed, as a plain list_channels lists it (an open the peer has not accepted is left out). */
  listChannelActivity(): Promise<FiberChannelActivity[]>;
  /**
   * Starts a cooperative close (shutdown_channel without `force`): fnn pays this node's share to the channel's own
   * shutdown script (the node's default_funding_lock_script, as the hub opens channels without one) at the channel's
   * commitment fee rate. fnn refuses it, with a plain Error, when the peer is offline or a TLC is pending.
   */
  closeChannel(channelId: string): Promise<void>;
}
