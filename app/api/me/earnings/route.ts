import { json, requireAccount, route } from "~/server/http";
import { earnings, transfersOf } from "~/server/services/transfers";

export const dynamic = "force-dynamic";

/** The earnings meter and the payment history (payouts and refunds) with payment hashes and preimages. */
export const GET = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const transfers = transfersOf(app, { accountId: account.id, limit: 200 }).map((t) => ({
    id: t.id,
    kind: t.kind,
    projectId: t.projectId,
    batchId: t.batchId,
    amount: t.amount,
    status: t.status,
    paymentHash: t.paymentHash,
    preimage: t.preimage,
    attempts: t.attempts,
    lastError: t.lastError,
    createdAt: t.createdAt,
    paidAt: t.paidAt,
  }));
  return json({ earnings: earnings(app, account.id), transfers });
});
