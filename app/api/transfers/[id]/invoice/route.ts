import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { attachInvoice } from "~/server/services/transfers";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const { invoice } = await body(req, z.object({ invoice: z.string().min(10).max(4_000) }));
  const t = await attachInvoice(app, account.id, params.id, invoice);
  return json({ transfer: { id: t.id, status: t.status, paymentHash: t.paymentHash } });
});
