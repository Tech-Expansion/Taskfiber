import { json, requireAccount, route } from "~/server/http";
import { closeProject } from "~/server/services/projects";

export const dynamic = "force-dynamic";

/** Stops new batches; the engine refunds the unspent budget to the requester's node once open batches are done. */
export const POST = route<{ id: string }>(async (req, { app, params }) => json({ project: closeProject(app, (await requireAccount(app, req)).id, params.id) }));
