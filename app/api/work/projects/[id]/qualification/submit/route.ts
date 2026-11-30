import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { submitQualification } from "~/server/services/work";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const { answers } = await body(req, z.object({ answers: z.record(z.string(), z.string().max(80)) }));
  return json({ result: submitQualification(app, account.id, params.id, answers) });
});
