import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { parseCkb } from "~/server/domain/money";
import { startFunding } from "~/server/services/projects";
import { badRequest } from "~/server/util";

export const dynamic = "force-dynamic";

/** A platform invoice for the budget (or a top-up amount): pay it from any Fiber node with a route to TaskFiber. */
export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const { amountCkb } = await body(req, z.object({ amountCkb: z.string().max(30).optional() }));
  const amount = amountCkb ? parseCkb(amountCkb) : undefined;
  if (amount === null) throw badRequest("The amount must be a positive CKB amount.");
  return json({ funding: await startFunding(app, account.id, params.id, amount) });
});
