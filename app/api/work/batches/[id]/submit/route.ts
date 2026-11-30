import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { submitBatch } from "~/server/services/work";

export const dynamic = "force-dynamic";

const answer = z.object({
  itemId: z.string(),
  value: z.string().max(80),
  extra: z.record(z.string(), z.string().max(40)).nullable().optional(),
  ms: z.number().int().min(0).max(86_400_000).nullable().optional(),
});

/** Submits the batch's answers once; the payout rule runs at once (docs/PRD.md step 3). */
export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const { answers } = await body(req, z.object({ answers: z.array(answer).max(100) }));
  return json({ result: submitBatch(app, account.id, params.id, answers) });
});
