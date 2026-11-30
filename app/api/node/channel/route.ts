import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { requestChannel } from "~/server/services/nodes";

export const dynamic = "force-dynamic";

/** Opens the platform's channel to the account's node; the node accepts it with `peerShare` (CKBolt hub-accept.ts). */
export const POST = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const { purpose, ref } = await body(req, z.object({ purpose: z.enum(["worker", "requester"]), ref: z.string().optional() }));
  return json(await requestChannel(app, account.id, purpose, purpose === "worker" ? "worker" : (ref ?? "")));
});
