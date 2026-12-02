/**
 * What the node panel says while the platform's channel to the visitor's node is confirming. It usually takes about a
 * minute. On 2026-12-02 two causes of channels that never became ready were found and fixed: WebKit's lost
 * Atomics.waitAsync wake-up froze the browser node (lib/webkit-wait-async.ts), and a second channel opened while the
 * platform's only cell was spent was aborted by fnn, then waited 10 minutes (now given up after a minute,
 * server/engine/jobs.ts). If it still takes far longer than usual, the visitor learns that, and that the page keeps
 * trying, rather than read "about a minute" for a quarter of an hour.
 */
export const OPENING_SLOW_MS = 5 * 60_000;

export function openingDetail(elapsedMs: number): string {
  if (elapsedMs < OPENING_SLOW_MS) return "The channel's funding transaction is confirming on CKB testnet (about a minute).";
  return "This is taking longer than usual (normally about a minute). Keep this tab open: if TaskFiber's node cannot open this channel, it gives up on it and opens a new one.";
}
