import { z } from "zod";
import { body, json, requireSessionAccount, route } from "~/server/http";
import { deleteWebhook, recentDeliveries, setWebhook, webhookView } from "~/server/services/webhooks";

export const dynamic = "force-dynamic";

/** The account's webhook (the secret only by its last 4 characters) and its 20 latest deliveries. */
export const GET = route(async (req, { app }) => {
  const account = await requireSessionAccount(app, req);
  return json({ webhook: webhookView(app, account.id), deliveries: recentDeliveries(app, account.id) });
});

/**
 * Sets or changes the URL and, optionally, the events it gets (`events`: a list, or null for the default set; left out:
 * unchanged). A new webhook gets a secret, answered this once, and is sent only events from now on.
 */
export const PUT = route(async (req, { app }) => {
  const account = await requireSessionAccount(app, req);
  const { url, events } = await body(req, z.object({ url: z.string().min(1).max(500), events: z.array(z.string().max(60)).max(20).nullable().optional() }));
  return json({ webhook: setWebhook(app, account.id, url, events) });
});

/** Removes the webhook; pending deliveries are dropped. */
export const DELETE = route(async (req, { app }) => {
  deleteWebhook(app, (await requireSessionAccount(app, req)).id);
  return json({ webhook: null });
});
