import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { resolveReview } from "~/server/services/projects";

export const dynamic = "force-dynamic";

/** The requester picks the label of an item whose three labels all differ. */
export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const { label } = await body(req, z.object({ label: z.string().max(80) }));
  resolveReview(app, account.id, params.id, label);
  return json({ ok: true });
});
