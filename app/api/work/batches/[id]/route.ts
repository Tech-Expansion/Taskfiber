import { json, requireAccount, route } from "~/server/http";
import { forbidden } from "~/server/util";
import { one } from "~/server/db/db";
import { batchView } from "~/server/services/work";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const owner = one<{ account_id: string }>(app.db, "SELECT account_id FROM batches WHERE id = ?", params.id);
  if (owner && owner.account_id !== account.id) throw forbidden("This is not your batch.");
  return json({ batch: batchView(app, params.id) });
});
