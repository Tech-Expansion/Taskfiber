/**
 * A workaround for a WebKit bug that stalls the browser Fiber node in Safari and on every iPhone browser.
 *
 * fiber-js runs the node in a dedicated worker that waits for its database worker with `Atomics.waitAsync` (no timeout).
 * In WebKit such a wait can stay pending after the other thread's `Atomics.notify`, until something unrelated wakes the
 * worker: WebKit bug 325822 (https://github.com/WebKit/WebKit/pull/77821, "Atomics.waitAsync in a dedicated worker can
 * stay unresolved after Atomics.notify until an unrelated event wakes the worker"), also seen on WebKit 27.2 by others.
 * Measured here on 2026-12-02 in Playwright's WebKit 27.2: about 5 of 16 channel setups stalled with the node silent
 * (no accept, the funding never finished, or no channel_ready though the funding was on chain), never in Chrome or
 * Firefox (docs/TEST_REPORT.md).
 *
 * The fix: in fiber-js's workers, `Atomics.waitAsync` also re-checks the watched value on a timer (1 ms, doubling to
 * 100 ms; the database worker waits like this whenever it is idle, so at most ten checks a second), and a lost wake-up
 * costs at most 100 ms instead of stalling the node. It is put in front of the
 * workers' scripts while fiber-js creates them (it builds them from Blobs), and only on WebKit.
 */

type WaitAsyncResult = { async: boolean; value: unknown };
type WaitAsync = (ta: Int32Array | BigInt64Array, index: number, value: number | bigint, timeout?: number) => WaitAsyncResult;
type Scope = { Atomics: typeof Atomics; setTimeout: (fn: () => void, ms: number) => unknown };

/**
 * Installs the re-checking `Atomics.waitAsync` in `scope` (a worker's global). Self-contained on purpose: its source is
 * also run inside the workers (WAIT_ASYNC_PRELUDE), so it uses nothing from this module.
 */
export function installWaitAsyncRecheck(scope: Scope): void {
  const atomics = scope.Atomics as unknown as { waitAsync?: WaitAsync & { recheck?: boolean }; load: (ta: Int32Array | BigInt64Array, index: number) => number | bigint };
  const native = atomics.waitAsync;
  if (typeof native !== "function" || native.recheck) return;
  const patched = function (ta: Int32Array | BigInt64Array, index: number, value: number | bigint, timeout?: number): WaitAsyncResult {
    const result = native.call(atomics, ta, index, value, timeout);
    if (!result.async) return result;
    let settled = false;
    const promise = new Promise(function (resolve) {
      (result.value as Promise<unknown>).then(function (v) {
        if (!settled) {
          settled = true;
          resolve(v);
        }
      });
      let delay = 1;
      const tick = function () {
        if (settled) return;
        if (atomics.load(ta, index) !== value) {
          settled = true;
          resolve("ok");
          return;
        }
        delay = Math.min(delay * 2, 100);
        scope.setTimeout(tick, delay);
      };
      scope.setTimeout(tick, delay);
    });
    return { async: true, value: promise };
  } as WaitAsync & { recheck?: boolean };
  patched.recheck = true;
  atomics.waitAsync = patched;
}

/** The same, as script text to put in front of a worker's own script. */
export const WAIT_ASYNC_PRELUDE = `(${installWaitAsyncRecheck.toString()})(self);\n`;

/** Safari, and every browser on an iPhone or iPad (they all use WebKit): AppleWebKit without Chrome's or Firefox's token. */
export function isWebKitEngine(userAgent: string): boolean {
  return /AppleWebKit\//.test(userAgent) && !/(Chrome|Chromium|Firefox)\//.test(userAgent);
}

/**
 * Runs `run` while every JavaScript Blob that uses Atomics.waitAsync (fiber-js's worker scripts) gets `prelude` in
 * front. `win.Blob` is put back afterwards, even if `run` throws.
 */
export async function withWorkerPrelude<T>(prelude: string, run: () => Promise<T>, win: { Blob: typeof Blob } = window): Promise<T> {
  const Original = win.Blob;
  class PreludeBlob extends Original {
    constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
      const script = options?.type === "text/javascript" && parts?.length === 1 && typeof parts[0] === "string" && parts[0].includes("Atomics.waitAsync");
      super(script ? [prelude, parts![0]!] : parts, options);
    }
  }
  win.Blob = PreludeBlob;
  try {
    return await run();
  } finally {
    win.Blob = Original;
  }
}
