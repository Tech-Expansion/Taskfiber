import { json, requireAccount, route } from "~/server/http";
import { all } from "~/server/db/db";
import { requireOwner } from "~/server/services/projects";
import { dashboard, reviewQueue } from "~/server/services/results";
import { transfersOf } from "~/server/services/transfers";

export const dynamic = "force-dynamic";

/** The requester's live dashboard of a project. */
export const GET = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  requireOwner(app, params.id, account.id);
  const events = all<{ id: number; at: number; level: string; kind: string; data: string | null }>(
    app.db,
    "SELECT id, at, level, kind, data FROM events WHERE project_id = ? ORDER BY id DESC LIMIT 40",
    params.id,
  );
  const refunds = transfersOf(app, { projectId: params.id })
    .filter((t) => t.kind === "refund")
    .map((t) => ({ id: t.id, amount: t.amount, status: t.status, paymentHash: t.paymentHash, preimage: t.preimage, lastError: t.lastError, paidAt: t.paidAt }));
  return json({ dashboard: dashboard(app, params.id), review: reviewQueue(app, params.id), events, refunds });
});
