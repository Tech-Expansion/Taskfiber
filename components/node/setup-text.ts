/**
 * What the node panel says while the platform's channel to the visitor's node is confirming. It usually takes about a
 * minute. Once in a while (seen once in about ten top-up channels on 2026-12-02, docs/TEST_REPORT.md) the browser node
 * does not report the channel ready although its funding transaction is on chain; then the visitor needs to know it is
 * taking too long and what to do, rather than read "about a minute" for a quarter of an hour.
 */
export const OPENING_SLOW_MS = 5 * 60_000;

export function openingDetail(elapsedMs: number): string {
  if (elapsedMs < OPENING_SLOW_MS) return "The channel's funding transaction is confirming on CKB testnet (about a minute).";
  return "This is taking longer than usual. Keep this tab open; if nothing changes in 10 minutes, reload the page and unlock your node to try again.";
}
