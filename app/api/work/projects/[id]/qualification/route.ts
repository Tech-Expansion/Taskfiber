import { json, requireAccount, route } from "~/server/http";
import { qualificationOf, startQualification } from "~/server/services/work";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async (req, { app, params }) =>
  json({ qualification: qualificationOf(app, (await requireAccount(app, req)).id, params.id) }),
);

/** Starts (or returns) the qualification test: gold items, answers hidden. */
export const POST = route<{ id: string }>(async (req, { app, params }) =>
  json({ qualification: startQualification(app, (await requireAccount(app, req)).id, params.id) }),
);
