import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "~/lib/api";

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: string) => vi.stubGlobal("fetch", async () => new Response(body, { status }));

describe("api", () => {
  it("passes the server's own error message through", async () => {
    answer(409, JSON.stringify({ error: { code: "channel_opening", message: "A channel with TaskFiber is already being opened." } }));
    await expect(api("/api/x")).rejects.toMatchObject({ status: 409, code: "channel_opening", message: "A channel with TaskFiber is already being opened." });
  });

  it("explains a gateway or server failure that sent no JSON (a proxy's 502), instead of a bare status", async () => {
    answer(502, "<html>Bad gateway</html>");
    const e = (await api("/api/x").catch((x) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe("http_error");
    expect(e.message).toBe("TaskFiber is not answering right now (HTTP 502). Try again in a minute.");
  });

  it("says what a client error without JSON was", async () => {
    answer(404, "");
    await expect(api("/api/x")).rejects.toMatchObject({ message: "TaskFiber could not handle this request (HTTP 404)." });
  });
});
