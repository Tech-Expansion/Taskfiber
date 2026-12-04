import { json, requireSessionAccount, route } from "~/server/http";
import { revokeApiKey } from "~/server/services/api-keys";

export const dynamic = "force-dynamic";

/** Revokes a key at once. */
export const DELETE = route<{ id: string }>(async (req, { app, params }) => json({ key: revokeApiKey(app, (await requireSessionAccount(app, req)).id, params.id) }));
