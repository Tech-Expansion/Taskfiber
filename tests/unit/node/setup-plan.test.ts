import { describe, expect, it } from "vitest";
import { nextSetupAction, ownRequestEnds, type SetupView } from "~/components/node/setup-plan";

const view = (over: { grant?: SetupView["grant"]; status?: SetupView["channel"]["status"]; temp?: string | null }): SetupView => ({
  connected: true,
  grant: over.grant === undefined ? { status: "confirmed", amount: "17000000000", txHash: "0xg", error: null } : over.grant,
  channel: { status: over.status ?? "none", platformCanSend: "0", nodeCanSend: "0", temporaryChannelId: over.temp ?? null },
});
const none = { accepted: null, pendingAccept: null };

describe("nextSetupAction", () => {
  it("follows grant, then channel, then the wait for its funding", () => {
    expect(nextSetupAction(view({ grant: null }), none)).toBe("ask-grant");
    expect(nextSetupAction(view({ grant: { status: "failed", amount: "1", txHash: null, error: "x" } }), none)).toBe("ask-grant");
    expect(nextSetupAction(view({ grant: { status: "sent", amount: "1", txHash: "0x", error: null } }), none)).toBe("wait-grant");
    expect(nextSetupAction(view({}), none)).toBe("open-channel");
    expect(nextSetupAction(view({ status: "opening", temp: "0xa" }), none)).toBe("opening");
    expect(nextSetupAction(view({ status: "requested", temp: "0xa" }), { accepted: "0xa", pendingAccept: null })).toBe("opening");
    expect(nextSetupAction(view({ status: "ready" }), none)).toBe("ready");
  });

  it("accepts the same channel again when TaskFiber's open reached the node after the node stopped trying", () => {
    // Seen on 2026-12-02 (hosted, WebKit): the open arrived after the ~20 s of accept retries; the platform waited
    // 10 minutes for an accept that never came, and the setup asked for a new channel only after that.
    expect(nextSetupAction(view({ status: "requested", temp: "0xa" }), { accepted: null, pendingAccept: "0xa" })).toBe("accept-again");
  });

  it("has a requester's node open its RUSD channel itself, after the grant for its reserve", () => {
    const selfOpen = { share: "1000000000", ckbNeeded: "24200000000", udtTypeScript: { codeHash: "0x" + "1".repeat(64), hashType: "type" as const, args: "0x01" } };
    expect(nextSetupAction({ ...view({ grant: null }), currency: "RUSD", selfOpen }, none)).toBe("ask-grant");
    expect(nextSetupAction({ ...view({}), currency: "RUSD", selfOpen }, none)).toBe("self-open");
    expect(nextSetupAction({ ...view({ status: "opening" }), currency: "RUSD", selfOpen }, none)).toBe("opening");
    expect(nextSetupAction({ ...view({ status: "ready" }), currency: "RUSD", selfOpen }, none)).toBe("ready");
  });

  it("goes straight to the channel when it is paid with the node's own CKB (no grant)", () => {
    const own = { ...view({ grant: null }), grantNeeded: false };
    expect(nextSetupAction(own, none)).toBe("open-channel");
    expect(nextSetupAction({ ...own, channel: { ...own.channel, status: "ready" } }, none)).toBe("ready");
  });

  it("asks for a new channel once TaskFiber gave up on the one the node missed", () => {
    expect(nextSetupAction(view({ status: "none" }), { accepted: null, pendingAccept: "0xa" })).toBe("open-channel");
    expect(nextSetupAction(view({ status: "requested", temp: "0xb" }), { accepted: null, pendingAccept: "0xa" })).toBe("open-channel");
  });
});

describe("ownRequestEnds", () => {
  // A channel paid with the node's own CKB: the server's refusals (too little CKB, too many channels, a bad share) do not
  // get better by waiting, but a server or network hiccup does (found by the independent review, 2026-12-07).
  it("ends the run on a refusal and keeps going through a hiccup", () => {
    expect(ownRequestEnds({ status: 409, code: "fund_first" })).toBe(true);
    expect(ownRequestEnds({ status: 409, code: "own_channel_limit" })).toBe(true);
    expect(ownRequestEnds({ status: 400, code: "bad_request" })).toBe(true);
    expect(ownRequestEnds({ status: 404, code: "no_node" })).toBe(true);
    expect(ownRequestEnds({ status: 409, code: "not_connected" })).toBe(false);
    expect(ownRequestEnds({ status: 409, code: "channel_opening" })).toBe(false);
    expect(ownRequestEnds({ status: 429, code: "rate_limited" })).toBe(false);
    expect(ownRequestEnds({ status: 500, code: "internal" })).toBe(false);
    expect(ownRequestEnds({ status: 503, code: "fiber_unavailable" })).toBe(false);
    expect(ownRequestEnds(new TypeError("Failed to fetch"))).toBe(false);
  });
});
