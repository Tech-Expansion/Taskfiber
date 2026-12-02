/**
 * What the node panel says while the platform's channel to the visitor's node is confirming. It usually takes about a
 * minute. In Safari's engine (Playwright's WebKit on Windows, 2026-12-02) about 5 in 16 channel setups stalled inside
 * fiber-js (the node did not accept, did not finish the funding, or did not report the channel ready); Chrome and
 * Firefox never did (docs/TEST_REPORT.md). Reloading and unlocking the node did not recover the one stall it was tried
 * on. So after a few minutes the visitor learns it is taking too long and what works, rather than read "about a
 * minute" for a quarter of an hour.
 */
export const OPENING_SLOW_MS = 5 * 60_000;

export function openingDetail(elapsedMs: number): string {
  if (elapsedMs < OPENING_SLOW_MS) return "The channel's funding transaction is confirming on CKB testnet (about a minute).";
  return "This is taking longer than usual (normally about a minute). Keep this tab open. If it is still not ready in 10 minutes, try again on a computer in Chrome or Firefox: this step sometimes stalls in Safari's engine.";
}
