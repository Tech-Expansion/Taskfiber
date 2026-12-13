import { z } from "zod";
import { body, json, requireAccount, route, viaApiKey } from "~/server/http";
import { requestGrant, workerRef } from "~/server/services/nodes";

export const dynamic = "force-dynamic";

export const POST = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const { purpose, ref, currency } = await body(
    req,
    z.object({ purpose: z.enum(["worker", "requester"]), ref: z.string().optional(), currency: z.enum(["CKB", "RUSD"]).optional() }),
  );
  const workerCurrency = currency ?? "CKB";
  return json({
    grant: await requestGrant(app, account.id, purpose, purpose === "worker" ? workerRef(workerCurrency) : (ref ?? ""), {
      viaApiKey: await viaApiKey(req),
      currency: workerCurrency,
    }),
  });
});
