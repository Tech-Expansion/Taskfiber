import { json, requireAccount, route } from "~/server/http";
import { requestBatch } from "~/server/services/work";

export const dynamic = "force-dynamic";

/** The worker's open batch, or a new one (18 real + 2 hidden gold items). */
export const POST = route<{ id: string }>(async (req, { app, params }) =>
  json({ batch: requestBatch(app, (await requireAccount(app, req)).id, params.id) }),
);
