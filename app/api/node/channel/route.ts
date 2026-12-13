import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { requestChannel, workerRef } from "~/server/services/nodes";

export const dynamic = "force-dynamic";

/**
 * Opens the platform's channel to the account's node; the node accepts it with `peerShare` (CKBolt hub-accept.ts), or by
 * itself when `autoAccept` (a worker's RUSD channel). For a channel paid with the node's own CKB, ref is "own:<id>" and
 * `shareCkb` the whole CKB the node puts in. A worker picks the currency (`currency`, CKB by default); a requester's is
 * the project's, and a requester's RUSD channel is opened by the requester's node instead (409 self_open).
 */
export const POST = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const { purpose, ref, shareCkb, currency } = await body(
    req,
    z.object({
      purpose: z.enum(["worker", "requester"]),
      ref: z.string().max(80).optional(),
      shareCkb: z.number().optional(),
      currency: z.enum(["CKB", "RUSD"]).optional(),
    }),
  );
  return json(await requestChannel(app, account.id, purpose, purpose === "worker" ? workerRef(currency ?? "CKB") : (ref ?? ""), { shareCkb, currency }));
});
