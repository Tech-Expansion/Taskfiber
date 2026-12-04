import { json, requireSessionAccount, route } from "~/server/http";
import { rotateSecret } from "~/server/services/webhooks";

export const dynamic = "force-dynamic";

/** A new signing secret; the old one stops working at once. */
export const POST = route(async (req, { app }) => json({ webhook: rotateSecret(app, (await requireSessionAccount(app, req)).id) }));
