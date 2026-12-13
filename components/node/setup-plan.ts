/**
 * The next step of setting up the channel TaskFiber pays into (node-provider.tsx, ensureSetup): grant → channel →
 * accept → funding confirms. Pure, so the order is unit-tested.
 */

/** What /api/node/setup reports for this node and purpose. */
export interface SetupView {
  connected: boolean;
  /** The channel's currency (a requester's: the project's). */
  currency?: "CKB" | "RUSD";
  /**
   * A requester's RUSD channel: this node opens it itself to TaskFiber's node with `share` RUSD (base units) and needs
   * `ckbNeeded` CKB on chain for its reserve. null or absent: TaskFiber opens the channel.
   */
  selfOpen?: { share: string; ckbNeeded: string; udtTypeScript: { codeHash: string; hashType: "type" | "data" | "data1" | "data2"; args: string } | null } | null;
  /** False for a channel paid with the node's own CKB ("Open channel"): no grant first. */
  grantNeeded?: boolean;
  grant: { status: "queued" | "sent" | "confirmed" | "failed"; amount: string; txHash: string | null; error: string | null } | null;
  channel: { status: "none" | "requested" | "opening" | "ready"; platformCanSend: string; nodeCanSend: string; temporaryChannelId: string | null };
}

export type SetupAction = "ready" | "opening" | "ask-grant" | "wait-grant" | "accept-again" | "open-channel" | "self-open";

/**
 * `accepted`: the temporary channel id this node accepted. `pendingAccept`: one it could not accept yet, because
 * TaskFiber's open had not reached it within the accept retries (vendor hub-accept.ts, about 20 s); while TaskFiber
 * still waits on that open, accepting it again is the way forward, not asking for another channel.
 */
export function nextSetupAction(view: SetupView, mem: { accepted: string | null; pendingAccept: string | null }): SetupAction {
  const ch = view.channel;
  if (ch.status === "ready") return "ready";
  if (ch.status === "opening" || (mem.accepted !== null && ch.temporaryChannelId === mem.accepted)) return "opening";
  if (view.grantNeeded !== false) {
    if (!view.grant || view.grant.status === "failed") return "ask-grant";
    if (view.grant.status !== "confirmed") return "wait-grant";
  }
  if (ch.status === "requested" && mem.pendingAccept !== null && ch.temporaryChannelId === mem.pendingAccept) return "accept-again";
  return view.selfOpen ? "self-open" : "open-channel";
}

/** The server's answers to a request for a channel that mean "not yet", not "no". */
const WAIT_CODES = new Set(["not_connected", "channel_opening"]);

/**
 * For a channel paid with the node's own CKB ("Open channel"), whether an error from asking for it ends the run: a
 * refusal (too little CKB on chain, too many channels, a bad share) does not get better by waiting, so say why and stop;
 * a server error, a rate limit or a network failure may, so keep going.
 */
export function ownRequestEnds(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("status" in error) || typeof error.status !== "number") return false;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  return error.status >= 400 && error.status < 500 && error.status !== 429 && !WAIT_CODES.has(code);
}
