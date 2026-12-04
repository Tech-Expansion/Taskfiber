import { z } from "zod";
import { body, json, requireSessionAccount, route } from "~/server/http";
import { createApiKey, listApiKeys } from "~/server/services/api-keys";

export const dynamic = "force-dynamic";

/** The account's API keys (never the keys themselves). */
export const GET = route(async (req, { app }) => json({ keys: listApiKeys(app, (await requireSessionAccount(app, req)).id) }));

/** A new key: returned once, in `key`. */
export const POST = route(async (req, { app }) => {
  const account = await requireSessionAccount(app, req);
  const { name } = await body(req, z.object({ name: z.string().max(200).optional() }));
  return json(createApiKey(app, account.id, name ?? ""));
});
