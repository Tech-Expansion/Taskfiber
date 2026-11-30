import { json, requireAccount, route } from "~/server/http";
import { workerProjects } from "~/server/services/views";

export const dynamic = "force-dynamic";

/** Active projects with the worker's standing on each. */
export const GET = route(async (req, { app }) => json({ projects: workerProjects(app, (await requireAccount(app, req)).id) }));
