import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { CATEGORIES, validSettings } from "~/server/domain/details";
import { TASK_TYPES } from "~/server/domain/categories";
import { CURRENCIES } from "~/server/domain/assets";
import { parseAmount } from "~/server/domain/money";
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

const item = z.object({ payload: z.record(z.string(), z.unknown()), goldAnswer: z.string().max(80).nullable().optional(), suggestion: z.string().max(80).nullable().optional() });

export const POST = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const input = await body(
    req,
    z.object({
      title: z.string().min(1).max(200),
      taskType: z.enum(TASK_TYPES),
      labelSet: z.array(z.string().max(40)).max(20).optional(),
      instructions: z.string().max(20_000),
      // What the project is priced, funded and paid out in (server/domain/assets.ts). CKB when absent.
      currency: z.enum(CURRENCIES as [string, ...string[]]).optional(),
      // The price per label in the project's currency, as text with up to 8 decimals. `priceCkb` is its older name.
      price: z.string().max(30).optional(),
      priceCkb: z.string().max(30).optional(),
      // Either the items, or the name of a server-side sample dataset (its gold answers never reach the browser).
      items: z.array(item).min(1).max(5_000).optional(),
      sample: z.string().max(40).optional(),
      // What workers are told and the requester's limits (server/domain/details.ts checks them).
      details: z
        .object({
          summary: z.string().max(400).optional(),
          category: z.enum(CATEGORIES).nullable().optional(),
          tags: z.array(z.string().max(60)).max(20).optional(),
          organization: z.string().max(200).optional(),
          website: z.string().max(400).optional(),
          guidelinesUrl: z.string().max(400).optional(),
          contact: z.string().max(300).optional(),
          internalNote: z.string().max(1_000).optional(),
          languages: z.array(z.string().max(60)).max(20).optional(),
          sensitive: z.boolean().optional(),
          visibility: z.enum(["public", "unlisted"]).optional(),
          closesAt: z.number().nullable().optional(),
          maxBatchesPerWorker: z.number().nullable().optional(),
        })
        .optional(),
      quality: z.object({ qualificationPass: z.number().optional(), minAccuracy: z.number().optional(), batchMinutes: z.number().optional() }).optional(),
    }),
  );
  const currency = input.currency === "RUSD" ? "RUSD" : "CKB";
  const price = parseAmount(input.price ?? input.priceCkb ?? "");
  if (price === null) throw badRequest(`The price per label must be a positive ${currency} amount (up to 8 decimals), in "price".`);
  const items = input.sample
    ? sampleItems(input.sample)
    : input.items?.map((i) => ({ payload: i.payload as unknown as ItemPayload, goldAnswer: i.goldAnswer, suggestion: i.suggestion }));
  if (!items) throw badRequest("Add items, or start from a sample dataset.");
  const project = createProject(app, account.id, { ...input, price, currency, items, settings: validSettings(input.quality ?? {}) });
  return json({ project, estimate: budgetEstimate(app, project) });
});
