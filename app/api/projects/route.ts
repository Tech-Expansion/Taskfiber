import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { parseCkb } from "~/server/domain/money";
import { budgetEstimate, createProject, escrow, listProjects, type ItemPayload } from "~/server/services/projects";
import { sampleItems } from "~/server/services/samples";
import { badRequest } from "~/server/util";

export const dynamic = "force-dynamic";

/** The requester's projects with their escrow. */
export const GET = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const projects = listProjects(app, { requesterId: account.id }).map((p) => ({ ...p, escrow: escrow(app, p.id), estimate: budgetEstimate(app, p) }));
  return json({ projects });
});

const item = z.object({ payload: z.record(z.string(), z.unknown()), goldAnswer: z.string().max(80).nullable().optional() });

export const POST = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const input = await body(
    req,
    z.object({
      title: z.string().min(1).max(200),
      taskType: z.enum(["pairwise", "image"]),
      labelSet: z.array(z.string().max(40)).max(20).optional(),
      instructions: z.string().max(20_000),
      priceCkb: z.string().max(30),
      // Either the items, or the name of a server-side sample dataset (its gold answers never reach the browser).
      items: z.array(item).min(1).max(5_000).optional(),
      sample: z.string().max(40).optional(),
    }),
  );
  const price = parseCkb(input.priceCkb);
  if (price === null) throw badRequest("The price per label must be a positive CKB amount (up to 8 decimals).");
  const items = input.sample
    ? sampleItems(input.sample)
    : input.items?.map((i) => ({ payload: i.payload as unknown as ItemPayload, goldAnswer: i.goldAnswer }));
  if (!items) throw badRequest("Add items, or start from a sample dataset.");
  const project = createProject(app, account.id, { ...input, price, items });
  return json({ project, estimate: budgetEstimate(app, project) });
});
