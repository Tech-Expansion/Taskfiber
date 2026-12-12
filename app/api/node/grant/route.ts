import { z } from "zod";
import { body, json, requireAccount, route, viaApiKey } from "~/server/http";
import { requestGrant } from "~/server/services/nodes";

export const dynamic = "force-dynamic";

export const POST = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const { purpose, ref } = await body(req, z.object({ purpose: z.enum(["worker", "requester"]), ref: z.string().optional() }));
  return json({ grant: await requestGrant(app, account.id, purpose, purpose === "worker" ? "worker" : (ref ?? ""), { viaApiKey: await viaApiKey(req) }) });
});
