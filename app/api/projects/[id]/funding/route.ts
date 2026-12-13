import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { parseAmount } from "~/server/domain/money";
import { currencyOf, startFunding } from "~/server/services/projects";
import { badRequest } from "~/server/util";

export const dynamic = "force-dynamic";

/**
 * A platform invoice for the budget (or a top-up `amount`, in the project's currency; `amountCkb` is its older name): pay
 * it from any Fiber node with a route to TaskFiber. An RUSD project's invoice is in RUSD.
 */
export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const input = await body(req, z.object({ amount: z.string().max(30).optional(), amountCkb: z.string().max(30).optional() }));
  const text = input.amount ?? input.amountCkb;
  const amount = text ? parseAmount(text) : undefined;
  if (amount === null) throw badRequest(`The amount must be a positive ${currencyOf(app, params.id)} amount.`);
  return json({ funding: await startFunding(app, account.id, params.id, amount) });
});
