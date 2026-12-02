import { describe, expect, it } from "vitest";
import { WAIT_ASYNC_PRELUDE, installWaitAsyncRecheck, isWebKitEngine, withWorkerPrelude } from "~/lib/webkit-wait-async";

/** A worker-like scope whose Atomics.waitAsync loses its wake-up, as WebKit's can (WebKit bug 325822). */
function lostWakeScope() {
  const atomics = Object.create(Atomics) as typeof Atomics & { waitAsync: unknown };
  atomics.waitAsync = () => ({ async: true, value: new Promise(() => undefined) });
  return { Atomics: atomics, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) };
}
type WaitAsync = (ta: Int32Array, index: number, value: number, timeout?: number) => { async: boolean; value: unknown };

describe("installWaitAsyncRecheck", () => {
  it("resolves a wait whose notify was lost, once the watched value has changed", async () => {
    const scope = lostWakeScope();
    installWaitAsyncRecheck(scope);
    const cell = new Int32Array(new SharedArrayBuffer(4));
    const r = (scope.Atomics.waitAsync as WaitAsync)(cell, 0, 0);
    expect(r.async).toBe(true);
    Atomics.store(cell, 0, 1); // the other side wrote, and its notify never arrived
    await expect(r.value).resolves.toBe("ok");
  });

  it("passes the native answer through: not-equal at once, and a normal notify", async () => {
    const scope = { Atomics: Object.create(Atomics) as typeof Atomics, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) };
    installWaitAsyncRecheck(scope);
    const cell = new Int32Array(new SharedArrayBuffer(4));
    Atomics.store(cell, 0, 7);
    expect((scope.Atomics.waitAsync as WaitAsync)(cell, 0, 0)).toEqual({ async: false, value: "not-equal" });
    const r = (scope.Atomics.waitAsync as WaitAsync)(cell, 0, 7, 10_000);
    Atomics.store(cell, 0, 8);
    Atomics.notify(cell, 0);
    await expect(r.value).resolves.toBe("ok");
  });

  it("is installed once", () => {
    const scope = lostWakeScope();
    installWaitAsyncRecheck(scope);
    const first = scope.Atomics.waitAsync;
    installWaitAsyncRecheck(scope);
    expect(scope.Atomics.waitAsync).toBe(first);
  });
});

describe("WAIT_ASYNC_PRELUDE", () => {
  it("is self-contained code that installs the re-check in a worker's global scope", async () => {
    const scope = lostWakeScope();
    new Function("self", WAIT_ASYNC_PRELUDE)(scope);
    const cell = new Int32Array(new SharedArrayBuffer(4));
    const r = (scope.Atomics.waitAsync as WaitAsync)(cell, 0, 0);
    Atomics.store(cell, 0, 3);
    await expect(r.value).resolves.toBe("ok");
  });
});

describe("withWorkerPrelude", () => {
  it("puts the prelude in front of worker scripts that use Atomics.waitAsync, while the callback runs", async () => {
    const win = { Blob } as { Blob: typeof Blob };
    const [worker, other] = await withWorkerPrelude("/*prelude*/", async () => [
      new win.Blob(["self.x = Atomics.waitAsync;"], { type: "text/javascript" }),
      new win.Blob(["plain text"], { type: "text/plain" }),
    ], win);
    expect(await worker!.text()).toBe("/*prelude*/self.x = Atomics.waitAsync;");
    expect(await other!.text()).toBe("plain text");
    expect(win.Blob).toBe(Blob);
  });

  it("restores Blob when the callback throws", async () => {
    const win = { Blob } as { Blob: typeof Blob };
    await expect(withWorkerPrelude("x", async () => { throw new Error("boom"); }, win)).rejects.toThrow("boom");
    expect(win.Blob).toBe(Blob);
  });
});

describe("isWebKitEngine", () => {
  it("is true for Safari and every iPhone browser, false for Chrome, Edge and Firefox on computers", () => {
    expect(isWebKitEngine("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")).toBe(true);
    expect(isWebKitEngine("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1")).toBe(true);
    expect(isWebKitEngine("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15")).toBe(true);
    expect(isWebKitEngine("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toBe(false);
    expect(isWebKitEngine("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")).toBe(false);
    expect(isWebKitEngine("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe(false);
  });
});
