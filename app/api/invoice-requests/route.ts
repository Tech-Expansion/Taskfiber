import { json, requireAccount, route } from "~/server/http";
import { invoiceRequests } from "~/server/services/transfers";

export const dynamic = "force-dynamic";

/** Payouts and refunds waiting for an invoice from the account's node. */
export const GET = route(async (req, { app }) => json({ requests: invoiceRequests(app, (await requireAccount(app, req)).id) }));
