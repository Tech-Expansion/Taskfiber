import { json, requireSessionAccount, route } from "~/server/http";
import { queueTestEvent } from "~/server/services/webhooks";

export const dynamic = "force-dynamic";

/** Queues a `webhook.test` event; the engine sends it within a few seconds. */
export const POST = route(async (req, { app }) => {
  queueTestEvent(app, (await requireSessionAccount(app, req)).id);
  return json({ queued: true });
});
