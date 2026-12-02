import { json, requireAccount, route } from "~/server/http";
import { workerProject } from "~/server/services/views";

export const dynamic = "force-dynamic";

/** One active project for its page, with the worker's standing: how an unlisted project's link opens. */
export const GET = route<{ id: string }>(async (req, { app, params }) => json({ project: workerProject(app, (await requireAccount(app, req)).id, params.id) }));
