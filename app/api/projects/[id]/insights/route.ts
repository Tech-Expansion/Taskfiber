import { json, requireAccount, route } from "~/server/http";
import { projectThroughput, projectWorkers } from "~/server/services/insights";
import { requireOwner } from "~/server/services/projects";

export const dynamic = "force-dynamic";

/** The project page's Workers tab and pace: each worker's standing and pay (by a per-project code), and the paid batches over time. */
export const GET = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  requireOwner(app, params.id, account.id);
  return json({ workers: projectWorkers(app, params.id), throughput: projectThroughput(app, params.id) });
});
