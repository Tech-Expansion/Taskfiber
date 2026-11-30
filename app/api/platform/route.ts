import { json, route } from "~/server/http";
import { AppError } from "~/server/util";

export const dynamic = "force-dynamic";

/** Where browser nodes dial the platform's Fiber node, and which node it is. */
export const GET = route(async (_req, { app }) => {
  const info = await app.payments.info().catch(() => {
    throw new AppError(503, "node_unreachable", "TaskFiber's Fiber node is not reachable right now. Try again in a minute.");
  });
  return json({ nodeId: info.nodeId, network: info.network, version: info.version, dialAddrs: app.env.platformDialAddrs, payments: app.env.paymentsDriver });
});
