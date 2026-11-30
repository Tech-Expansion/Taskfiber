/**
 * Next.js calls register() once when a server process starts. On the Node runtime it starts TaskFiber's engine loop
 * (server/engine/engine.ts), which pays payouts, watches fundings, sends grants and expires batches.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { getApp } = await import("./server/context");
  const { startEngine } = await import("./server/engine/engine");
  startEngine(getApp());
}
