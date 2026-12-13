import { json, requireAdmin, route } from "~/server/http";
import { liquidity } from "~/server/services/nodes";
import { adminOverview } from "~/server/services/views";

export const dynamic = "force-dynamic";

/**
 * Projects, workers, payouts (failed first), needs-review items, grants, the platform node's channels (with what it can
 * pay out in CKB and in RUSD), the event log.
 */
export const GET = route(async (req, { app }) => {
  await requireAdmin(app, req);
  const [info, channels, wallet] = await Promise.all([
    app.payments.info().catch(() => null),
    app.payments.channels().catch(() => []),
    app.chain.wallet().catch(() => null),
  ]);
  return json({ ...adminOverview(app), node: { info, channels, liquidity: liquidity(channels), rusdLiquidity: liquidity(channels, "RUSD") }, grantWallet: wallet });
});
