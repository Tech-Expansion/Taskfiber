import type { AppContext } from "../context";
import { tick } from "./jobs";

/**
 * Runs the engine's jobs every `engineIntervalMs`, one tick at a time (a slow tick delays the next, never overlaps it).
 * Started once per process from instrumentation.ts; the flag on globalThis keeps Next.js dev reloads from starting a
 * second loop.
 */
const KEY = Symbol.for("taskfiber.engine");
type Holder = { [KEY]?: { stop: () => void } };

export function startEngine(ctx: AppContext): void {
  const holder = globalThis as Holder;
  if (holder[KEY] || !ctx.env.engineEnabled) return;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const loop = async () => {
    if (stopped) return;
    try {
      await tick(ctx);
    } finally {
      if (!stopped) timer = setTimeout(loop, ctx.env.engineIntervalMs);
    }
  };
  holder[KEY] = {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
  timer = setTimeout(loop, 500);
  console.log(JSON.stringify({ t: new Date().toISOString(), level: "info", kind: "engine.started", data: { intervalMs: ctx.env.engineIntervalMs, payments: ctx.env.paymentsDriver } }));
}

export function stopEngine(): void {
  const holder = globalThis as Holder;
  holder[KEY]?.stop();
  delete holder[KEY];
}
