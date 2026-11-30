import { json, requireAccount, route } from "~/server/http";
import { setupView, type Purpose } from "~/server/services/nodes";

export const dynamic = "force-dynamic";

/** Grant and channel state of the account's node for a purpose: ?purpose=worker, or ?purpose=requester&ref=<project>. */
export const GET = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const purpose: Purpose = req.nextUrl.searchParams.get("purpose") === "requester" ? "requester" : "worker";
  const ref = purpose === "worker" ? "worker" : (req.nextUrl.searchParams.get("ref") ?? "");
  return json(await setupView(app, account.id, purpose, ref));
});
