import type { AppContext } from "../context";
import { all, one, run, tx } from "../db/db";
import { DEFAULT_SETTINGS, minGoldItems, readSettings, type QcSettings } from "../domain/config";
import { escrowOf, estimateBudget, type BudgetEstimate, type Escrow, type LedgerKind } from "../domain/money";
import { AppError, badRequest, conflict, forbidden, logEvent, newId, notFound, sha256Hex } from "../util";
import { readDetails, validDetails, type ProjectDetails } from "../domain/details";
import { isCurrency, type Currency } from "../domain/assets";

import { TASK_TYPES, type TaskType } from "../domain/categories";

export type { TaskType } from "../domain/categories";
export type ProjectStatus = "funding" | "active" | "closing" | "closed";

/** Pairwise rating: which response is better. The optional "contains a factual error?" answer rides along in `extra`. */
export const PAIRWISE_LABELS = ["A", "B"] as const;
export const DEFAULT_IMAGE_LABELS = ["cat", "dog", "other"] as const;
export const DEFAULT_TEXT_LABELS = ["positive", "negative", "neutral"] as const;

export interface PairwisePayload {
  prompt: string;
  responseA: string;
  responseB: string;
}
export interface ImagePayload {
  /** A same-origin path (uploaded files and samples are served by the app; the pages are cross-origin isolated). */
  image: string;
  caption?: string;
}
/** Text classification: sentiment, intent, moderation. `context` is optional (a product name, the conversation so far). */
export interface TextPayload {
  text: string;
  context?: string;
}
export type ItemPayload = PairwisePayload | ImagePayload | TextPayload;

export interface ItemInput {
  payload: ItemPayload;
  /** The known answer of a gold item; absent for a real item. */
  goldAnswer?: string | null;
  /** A model's guess (one of the labels) that workers confirm or correct; check items get the server's own. */
  suggestion?: string | null;
}

export interface Project {
  id: string;
  requesterId: string;
  title: string;
  taskType: TaskType;
  labelSet: string[];
  instructions: string;
  /** Price per label, in base units of `currency`. */
  price: bigint;
  /** What the project is priced, funded, refunded and paid out in (server/domain/assets.ts). */
  currency: Currency;
  settings: QcSettings;
  details: ProjectDetails;
  status: ProjectStatus;
  createdAt: number;
  closedAt: number | null;
}

interface ProjectRow {
  id: string;
  requester_id: string;
  title: string;
  task_type: TaskType;
  label_set: string;
  instructions: string;
  price: string;
  currency: Currency;
  settings: string;
  details: string | null;
  status: ProjectStatus;
  created_at: number;
  closed_at: number | null;
}

const toProject = (r: ProjectRow): Project => ({
  id: r.id,
  requesterId: r.requester_id,
  title: r.title,
  taskType: r.task_type,
  labelSet: JSON.parse(r.label_set) as string[],
  instructions: r.instructions,
  price: BigInt(r.price),
  currency: r.currency ?? "CKB",
  settings: readSettings(r.settings),
  details: readDetails(r.details),
  status: r.status,
  createdAt: r.created_at,
  closedAt: r.closed_at,
});

export function getProject(ctx: AppContext, id: string): Project {
  const row = one<ProjectRow>(ctx.db, "SELECT * FROM projects WHERE id = ?", id);
  if (!row) throw notFound("Project");
  return toProject(row);
}

export function requireOwner(ctx: AppContext, projectId: string, accountId: string): Project {
  const p = getProject(ctx, projectId);
  if (p.requesterId !== accountId) throw forbidden("Only the project's requester can do that.");
  return p;
}

const TEXT_MAX = 20_000;
const LABEL_MAX = 40;
const ITEMS_MAX = 5_000;

function validPayload(taskType: TaskType, payload: unknown): ItemPayload {
  if (typeof payload !== "object" || payload === null) throw badRequest("Each item needs a payload object.");
  const p = payload as Record<string, unknown>;
  const text = (k: string, required = true): string => {
    const v = p[k];
    if (v === undefined || v === null || v === "") {
      if (required) throw badRequest(`Each ${taskType} item needs "${k}".`);
      return "";
    }
    if (typeof v !== "string" || v.length > TEXT_MAX) throw badRequest(`"${k}" must be text of at most ${TEXT_MAX} characters.`);
    return v;
  };
  if (taskType === "pairwise") return { prompt: text("prompt"), responseA: text("responseA"), responseB: text("responseB") };
  if (taskType === "text") {
    const context = text("context", false);
    return context ? { text: text("text"), context } : { text: text("text") };
  }
  const image = text("image");
  if (!image.startsWith("/") || image.startsWith("//")) throw badRequest('An image item\'s "image" must be a path on this site (upload the files).');
  const caption = text("caption", false);
  return caption ? { image, caption } : { image };
}

export interface CreateProjectInput {
  title: string;
  taskType: TaskType;
  labelSet?: string[];
  instructions: string;
  price: bigint;
  /** CKB when absent. */
  currency?: Currency;
  items: ItemInput[];
  settings?: Partial<QcSettings>;
  /** What workers are told beyond title and instructions, and the requester's limits (domain/details.ts). */
  details?: Partial<ProjectDetails>;
}

/**
 * The server's suggestions on check items of an assisted project: wrong on half of them (every other item in the order
 * of a hash of its id), right on the rest, so a worker who accepts every guess fails. The requester's own guesses on
 * check items are ignored.
 */
export function goldSuggestions(gold: readonly { id: string; answer: string }[], labelSet: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  const ordered = [...gold].sort((a, b) => (sha256Hex(a.id) < sha256Hex(b.id) ? -1 : 1));
  ordered.forEach((g, k) => {
    if (k % 2 === 1) return void out.set(g.id, g.answer);
    const others = labelSet.filter((l) => l !== g.answer);
    out.set(g.id, others[Number.parseInt(sha256Hex(`${g.id}:wrong`).slice(0, 8), 16) % others.length]!);
  });
  return out;
}

/** Creates a project in `funding` with its items; it needs at least minGoldItems gold items and one real item. */
export function createProject(ctx: AppContext, requesterId: string, input: CreateProjectInput): Project {
  const title = input.title.trim().slice(0, 120);
  if (!title) throw badRequest("Give the project a title.");
  if (!TASK_TYPES.includes(input.taskType)) throw badRequest("Unknown task type.");
  const currency = input.currency ?? "CKB";
  if (!isCurrency(currency)) throw badRequest("The currency must be CKB or RUSD.");
  if (input.price <= 0n) throw badRequest(`The price per label must be more than 0 ${currency}.`);
  const labelSet =
    input.taskType === "pairwise"
      ? [...PAIRWISE_LABELS]
      : [...new Set((input.labelSet?.length ? input.labelSet : input.taskType === "text" ? [...DEFAULT_TEXT_LABELS] : [...DEFAULT_IMAGE_LABELS]).map((l) => l.trim()).filter(Boolean))];
  if (labelSet.length < 2 || labelSet.some((l) => l.length > LABEL_MAX)) throw badRequest(`Give at least 2 labels of at most ${LABEL_MAX} characters.`);
  const settings: QcSettings = { ...DEFAULT_SETTINGS, ...(input.settings ?? {}) };
  if (input.items.length === 0 || input.items.length > ITEMS_MAX) throw badRequest(`A project has 1 to ${ITEMS_MAX} items.`);

  const label = (v: string) => labelSet.find((l) => l.toLowerCase() === v.toLowerCase());
  const items = input.items.map((item, i) => {
    const payload = validPayload(input.taskType, item.payload);
    const gold = item.goldAnswer?.trim() || null;
    if (gold !== null && !label(gold)) {
      throw badRequest(`Item ${i + 1}: gold answer "${gold}" is not one of the labels (${labelSet.join(", ")}).`);
    }
    const suggestion = item.suggestion?.trim() || null;
    if (suggestion !== null && !label(suggestion)) {
      throw badRequest(`Item ${i + 1}: suggestion "${suggestion}" is not one of the labels (${labelSet.join(", ")}).`);
    }
    return { id: newId("itm"), payload, gold: gold === null ? null : label(gold)!, suggestion: suggestion === null ? null : label(suggestion)! };
  });
  // Suggestions on every real item or on none: otherwise their presence would tell real items from check items.
  const realItems = items.filter((i) => i.gold === null);
  const assisted = realItems.some((i) => i.suggestion !== null);
  if (assisted && realItems.some((i) => i.suggestion === null)) {
    throw badRequest("Give a suggestion (your model's guess) on every real item, or on none.");
  }
  const serverGuesses = assisted ? goldSuggestions(items.filter((i) => i.gold !== null).map((i) => ({ id: i.id, answer: i.gold! })), labelSet) : new Map<string, string>();
  for (const i of items) i.suggestion = !assisted ? null : i.gold === null ? i.suggestion : serverGuesses.get(i.id)!;
  const goldCount = items.filter((i) => i.gold !== null).length;
  if (goldCount < minGoldItems(settings)) {
    throw badRequest(`Mark at least ${minGoldItems(settings)} gold items: ${settings.qualificationItems} for the qualification test and ${settings.batchGold} per batch. This project has ${goldCount}.`);
  }
  if (goldCount === items.length) throw badRequest("Add at least one item that is not gold: those are the items you want labelled.");

  const now = ctx.now();
  const project: Project = {
    id: newId("prj"),
    requesterId,
    title,
    taskType: input.taskType,
    labelSet,
    instructions: input.instructions.trim().slice(0, TEXT_MAX),
    price: input.price,
    currency,
    settings,
    details: validDetails(input.details ?? {}, now),
    status: "funding",
    createdAt: now,
    closedAt: null,
  };
  tx(ctx.db, () => {
    run(
      ctx.db,
      "INSERT INTO projects (id, requester_id, title, task_type, label_set, instructions, price, currency, settings, details, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      project.id,
      requesterId,
      title,
      project.taskType,
      JSON.stringify(labelSet),
      project.instructions,
      project.price.toString(),
      currency,
      JSON.stringify(settings),
      JSON.stringify(project.details),
      project.status,
      now,
      now,
    );
    const insert = ctx.db.prepare(
      "INSERT INTO items (id, project_id, seq, payload, is_gold, gold_answer, state, next_slot, labels_needed, suggestion) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)",
    );
    items.forEach((item, seq) => {
      const isGold = item.gold !== null;
      insert.run(item.id, project.id, seq, JSON.stringify(item.payload), isGold ? 1 : 0, item.gold, isGold ? null : "first", isGold ? 0 : 1, item.suggestion);
    });
  });
  logEvent(ctx, "info", "project.created", { projectId: project.id, accountId: requesterId, data: { items: items.length, gold: goldCount, assisted, currency } });
  return project;
}

/* ------------------------------------------------------------------------------------------------ Escrow */

export function escrow(ctx: AppContext, projectId: string): Escrow {
  const rows = all<{ kind: LedgerKind; amount: string }>(ctx.db, "SELECT kind, amount FROM ledger WHERE project_id = ?", projectId);
  return escrowOf(rows.map((r) => ({ kind: r.kind, amount: BigInt(r.amount) })));
}

/** Writes one ledger row; a second write with the same kind and ref is ignored (idempotent). */
export function ledgerWrite(ctx: AppContext, projectId: string, kind: LedgerKind, amount: bigint, ref: string): void {
  run(ctx.db, "INSERT OR IGNORE INTO ledger (project_id, kind, amount, ref, created_at) VALUES (?, ?, ?, ?, ?)", projectId, kind, amount.toString(), ref, ctx.now());
}

/** Whether the project's items carry a model's suggestion (the requester sent one on every real item). */
export function isAssisted(ctx: AppContext, projectId: string): boolean {
  return one(ctx.db, "SELECT 1 FROM items WHERE project_id = ? AND suggestion IS NOT NULL LIMIT 1", projectId) !== undefined;
}

export function realItemCount(ctx: AppContext, projectId: string): number {
  return one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 0", projectId)!.n;
}

export function budgetEstimate(ctx: AppContext, project: Project): BudgetEstimate {
  return estimateBudget(realItemCount(ctx, project.id), project.price, project.settings);
}

/* ------------------------------------------------------------------------------------------------ Funding */

export const FUNDING_INVOICE_SECONDS = 3_600;

export interface FundingInvoice {
  id: string;
  invoice: string;
  /** In the project's currency. */
  amount: bigint;
  currency: Currency;
  expiresAt: number;
  status: "open" | "paid" | "expired";
}

/**
 * The platform invoice the requester pays to fund (or top up) the project: the budget estimate by default. An open,
 * unexpired invoice for the same amount is reused, so a reload never creates a second one.
 */
export async function startFunding(ctx: AppContext, requesterId: string, projectId: string, amount?: bigint): Promise<FundingInvoice> {
  const project = requireOwner(ctx, projectId, requesterId);
  if (project.status === "closing" || project.status === "closed") throw conflict("project_closed", "This project is closed.");
  const want = amount ?? budgetEstimate(ctx, project).total;
  if (want <= 0n) throw badRequest(`The amount must be more than 0 ${project.currency}.`);
  const existing = one<{ id: string; invoice: string; amount: string; expires_at: number }>(
    ctx.db,
    "SELECT * FROM fundings WHERE project_id = ? AND status = 'open' AND amount = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1",
    projectId,
    want.toString(),
    ctx.now() + 5 * 60_000,
  );
  if (existing) return { id: existing.id, invoice: existing.invoice, amount: BigInt(existing.amount), currency: project.currency, expiresAt: existing.expires_at, status: "open" };

  const { invoice, paymentHash } = await ctx.payments.createInvoice({
    amount: want,
    currency: project.currency,
    description: `TaskFiber budget: ${project.title}`.slice(0, 120),
    expirySeconds: FUNDING_INVOICE_SECONDS,
  });
  const f: FundingInvoice = { id: newId("fnd"), invoice, amount: want, currency: project.currency, expiresAt: ctx.now() + FUNDING_INVOICE_SECONDS * 1000, status: "open" };
  run(
    ctx.db,
    "INSERT INTO fundings (id, project_id, amount, invoice, payment_hash, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)",
    f.id,
    projectId,
    want.toString(),
    invoice,
    paymentHash,
    f.expiresAt,
    ctx.now(),
  );
  logEvent(ctx, "info", "funding.invoice", { projectId, accountId: requesterId, ref: f.id, data: { amount: want, currency: project.currency, paymentHash } });
  return f;
}

export function fundingsOf(ctx: AppContext, projectId: string): FundingInvoice[] {
  const { currency } = getProject(ctx, projectId);
  return all<{ id: string; invoice: string; amount: string; expires_at: number; status: FundingInvoice["status"] }>(
    ctx.db,
    "SELECT * FROM fundings WHERE project_id = ? ORDER BY created_at DESC",
    projectId,
  ).map((r) => ({ id: r.id, invoice: r.invoice, amount: BigInt(r.amount), currency, expiresAt: r.expires_at, status: r.status }));
}

/** A project's currency, by id (CKB for an unknown id, which the caller's own checks refuse). */
export function currencyOf(ctx: AppContext, projectId: string): Currency {
  return one<{ currency: Currency }>(ctx.db, "SELECT currency FROM projects WHERE id = ?", projectId)?.currency ?? "CKB";
}

/* ------------------------------------------------------------------------------------------------ Close */

/** Stops new batches. The engine refunds what is left once open batches are done (jobs.ts, closeProjects). */
export function closeProject(ctx: AppContext, requesterId: string, projectId: string): Project {
  const project = requireOwner(ctx, projectId, requesterId);
  if (project.status === "closed" || project.status === "closing") return project;
  run(ctx.db, "UPDATE projects SET status = 'closing', updated_at = ? WHERE id = ?", ctx.now(), projectId);
  logEvent(ctx, "info", "project.closing", { projectId, accountId: requesterId });
  return { ...project, status: "closing" };
}

/** The requester picks the label of an item the workers could not agree on. */
export function resolveReview(ctx: AppContext, requesterId: string, itemId: string, label: string): void {
  const item = one<{ project_id: string; state: string }>(ctx.db, "SELECT project_id, state FROM items WHERE id = ?", itemId);
  if (!item) throw notFound("Item");
  const project = requireOwner(ctx, item.project_id, requesterId);
  if (item.state !== "needs_review") throw conflict("not_in_review", "This item does not need review.");
  const chosen = project.labelSet.find((l) => l.toLowerCase() === label.trim().toLowerCase());
  if (!chosen) throw badRequest(`Choose one of: ${project.labelSet.join(", ")}.`);
  run(
    ctx.db,
    "UPDATE items SET state = 'final', final_label = ?, agreement = 'requester review', confidence = NULL, finalized_at = ? WHERE id = ?",
    chosen,
    ctx.now(),
    itemId,
  );
  logEvent(ctx, "info", "item.reviewed", { projectId: project.id, accountId: requesterId, ref: itemId, data: { label: chosen } });
}

export function assertActiveForWork(project: Project, now: number): void {
  if (project.status === "funding") throw new AppError(409, "not_funded", "This project is not funded yet.");
  if (project.status !== "active") throw new AppError(409, "project_closed", "This project is closed to new work.");
  if (project.details.closesAt !== null && now >= project.details.closesAt) throw new AppError(409, "project_closed", "This project closed to new work on its close date.");
}

/** Active projects past their close date: closed like a requester's close (open batches finish, then the refund). */
export function closeExpired(ctx: AppContext): Project[] {
  const due = listProjects(ctx, { status: ["active"] }).filter((p) => p.details.closesAt !== null && ctx.now() >= p.details.closesAt);
  for (const p of due) {
    run(ctx.db, "UPDATE projects SET status = 'closing', updated_at = ? WHERE id = ? AND status = 'active'", ctx.now(), p.id);
    logEvent(ctx, "info", "project.closing", { projectId: p.id, accountId: p.requesterId, data: { reason: "close date" } });
  }
  return due;
}

export function listProjects(ctx: AppContext, filter: { requesterId?: string; status?: ProjectStatus[] } = {}): Project[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.requesterId) {
    where.push("requester_id = ?");
    params.push(filter.requesterId);
  }
  if (filter.status?.length) {
    where.push(`status IN (${filter.status.map(() => "?").join(", ")})`);
    params.push(...filter.status);
  }
  const sql = `SELECT * FROM projects ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC`;
  return all<ProjectRow>(ctx.db, sql, ...params).map(toProject);
}
