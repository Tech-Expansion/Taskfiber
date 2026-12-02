import { json, requireAccount, route } from "~/server/http";
import { qualificationOf, startQualification } from "~/server/services/work";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async (req, { app, params }) =>
  json({ qualification: qualificationOf(app, (await requireAccount(app, req)).id, params.id) }),
);

/**
 * Starts (or returns) the qualification test: gold items, answers hidden. Body (optional): { acceptSensitive: true }
 * once the worker confirmed a project marked sensitive.
 */
export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const input = (await req.json().catch(() => ({}))) as { acceptSensitive?: unknown };
  return json({ qualification: startQualification(app, account.id, params.id, { acceptSensitive: input?.acceptSensitive === true }) });
});
