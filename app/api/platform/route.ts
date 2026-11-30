import { json, route } from "~/server/http";

export const dynamic = "force-dynamic";

/** Where browser nodes dial the platform's Fiber node, and which node it is. */
export const GET = route(async (_req, { app }) => {
  const info = await app.payments.info();
  return json({ nodeId: info.nodeId, network: info.network, version: info.version, dialAddrs: app.env.platformDialAddrs, payments: app.env.paymentsDriver });
});
