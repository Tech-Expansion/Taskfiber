import { z } from "zod";
import { body, json, requireAccount, route, viaApiKey } from "~/server/http";
import { sendTransfers } from "~/server/engine/jobs";
import { attachInvoice } from "~/server/services/transfers";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const { invoice } = await body(req, z.object({ invoice: z.string().min(10).max(4_000) }));
  const t = await attachInvoice(app, account.id, params.id, invoice, { viaApiKey: await viaApiKey(req) });
  // Pay now rather than at the engine's next tick; the engine's lock keeps it to one run at a time.
  if (app.env.engineEnabled) void sendTransfers(app).catch(() => undefined);
  return json({ transfer: { id: t.id, status: t.status, paymentHash: t.paymentHash } });
});
