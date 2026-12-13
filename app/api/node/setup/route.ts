import { json, requireAccount, route } from "~/server/http";
import { setupView, workerRef, type Purpose } from "~/server/services/nodes";

export const dynamic = "force-dynamic";

/**
 * Grant and channel state of the account's node for a purpose: ?purpose=worker (&currency=RUSD for the RUSD payout
 * channel; CKB by default), or ?purpose=requester&ref=<project> (the project's currency).
 */
export const GET = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const params = req.nextUrl.searchParams;
  const purpose: Purpose = params.get("purpose") === "requester" ? "requester" : "worker";
  const currency = params.get("currency") === "RUSD" ? "RUSD" : "CKB";
  const ref = purpose === "worker" ? workerRef(currency) : (params.get("ref") ?? "");
  return json(await setupView(app, account.id, purpose, ref, currency));
});
