import { json, requireAccount, route } from "~/server/http";
import { myWork } from "~/server/services/views";

export const dynamic = "force-dynamic";

/** The projects this account has worked on (qualification taken), closed ones included: the dashboard's work list. */
export const GET = route(async (req, { app }) => json({ work: myWork(app, (await requireAccount(app, req)).id) }));
