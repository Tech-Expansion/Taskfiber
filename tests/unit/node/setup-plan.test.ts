import { describe, expect, it } from "vitest";
import { nextSetupAction, type SetupView } from "~/components/node/setup-plan";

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

  it("asks for a new channel once TaskFiber gave up on the one the node missed", () => {
    expect(nextSetupAction(view({ status: "none" }), { accepted: null, pendingAccept: "0xa" })).toBe("open-channel");
    expect(nextSetupAction(view({ status: "requested", temp: "0xb" }), { accepted: null, pendingAccept: "0xa" })).toBe("open-channel");
  });
});
