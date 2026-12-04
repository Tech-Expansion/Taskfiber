import { z } from "zod";
import { body, json, requireSessionAccount, route } from "~/server/http";
import { deleteWebhook, recentDeliveries, setWebhook, webhookOf } from "~/server/services/webhooks";

export const dynamic = "force-dynamic";

/** The account's webhook (with its signing secret) and its 20 latest deliveries. */
export const GET = route(async (req, { app }) => {
  const account = await requireSessionAccount(app, req);
  return json({ webhook: webhookOf(app, account.id), deliveries: recentDeliveries(app, account.id) });
});

/** Sets or changes the URL. A new webhook gets a secret and is sent only events from now on. */
export const PUT = route(async (req, { app }) => {
  const account = await requireSessionAccount(app, req);
  const { url } = await body(req, z.object({ url: z.string().min(1).max(500) }));
  return json({ webhook: setWebhook(app, account.id, url) });
});

/** Removes the webhook; pending deliveries are dropped. */
export const DELETE = route(async (req, { app }) => {
  deleteWebhook(app, (await requireSessionAccount(app, req)).id);
  return json({ webhook: null });
});
