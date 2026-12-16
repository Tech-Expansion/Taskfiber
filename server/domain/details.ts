import { badRequest } from "../util";
import { DEFAULT_SETTINGS, type QcSettings } from "./config";

/**
 * What a requester tells workers about a project, beyond its title, instructions and price, after the posting forms of
 * work platforms (MTurk, Toloka, Sapien, Dework, Gitcoin, Superteam Earn, LaborX). Stored as JSON in
 * projects.details. The close date, the batch cap and the visibility are enforced (services/work.ts, views.ts,
 * engine/jobs.ts); the rest is shown to workers, except the internal note, which only the requester sees.
 */

import { CATEGORIES, type Category } from "./categories";

export { CATEGORIES, CATEGORY_NAMES, type Category } from "./categories";

export interface ProjectDetails {
  /** One line for the task list. */
  summary: string;
  category: Category | null;
  tags: string[];
  organization: string;
  website: string | null;
  /** Guidelines or examples (a document, a page). */
  guidelinesUrl: string | null;
  /** Where workers can ask: an email, a Telegram or X handle. */
  contact: string;
  /** Only the requester sees it (an order number, a reminder). */
  internalNote: string;
  /** Languages workers need. Shown, not checked: TaskFiber has no worker profiles. */
  languages: string[];
  /** Workers confirm before the qualification test. */
  sensitive: boolean;
  /** Unlisted projects are not in the task list; their link works. */
  visibility: "public" | "unlisted";
  /** No new work after this time (ms); then the project closes and the rest is refunded. */
  closesAt: number | null;
  maxBatchesPerWorker: number | null;
}

export type PublicDetails = Omit<ProjectDetails, "internalNote">;

export const EMPTY_DETAILS: ProjectDetails = Object.freeze({
  summary: "",
  category: null,
  tags: [],
  organization: "",
  website: null,
  guidelinesUrl: null,
  contact: "",
  internalNote: "",
  languages: [],
  sensitive: false,
  visibility: "public",
  closesAt: null,
  maxBatchesPerWorker: null,
}) as ProjectDetails;

const HOUR = 3_600_000;

function text(value: unknown, max: number, name: string): string {
  const t = typeof value === "string" ? value.trim() : "";
  if (t.length > max) throw badRequest(`${name}: at most ${max} characters.`);
  return t;
}

function list(value: unknown, maxEach: number, name: string): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(value) ? value : []) {
    const t = typeof v === "string" ? v.trim() : "";
    if (!t) continue;
    if (t.length > maxEach) throw badRequest(`${name}: each at most ${maxEach} characters.`);
    if (!out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, 5);
}

function link(value: unknown, name: string): string | null {
  const t = typeof value === "string" ? value.trim() : "";
  if (!t) return null;
  let url: URL;
  try {
    url = new URL(t);
  } catch {
    throw badRequest(`${name}: give a full https:// link.`);
  }
  if (url.protocol !== "https:") throw badRequest(`${name}: only https:// links.`);
  if (url.href.length > 300) throw badRequest(`${name}: at most 300 characters.`);
  return url.href;
}

/** Checks and normalises the details a requester entered; errors are sentences for the form. */
export function validDetails(input: Partial<ProjectDetails>, now: number): ProjectDetails {
  const category = input.category ?? null;
  if (category !== null && !CATEGORIES.includes(category)) throw badRequest("Pick a category from the list.");
  const visibility = input.visibility ?? "public";
  if (visibility !== "public" && visibility !== "unlisted") throw badRequest("Visibility is public or unlisted.");
  const closesAt = input.closesAt ?? null;
  if (closesAt !== null) {
    if (!Number.isFinite(closesAt) || closesAt < now + HOUR) throw badRequest("The close date must be at least an hour from now.");
    if (closesAt > now + 366 * 24 * HOUR) throw badRequest("The close date must be within a year.");
  }
  const cap = input.maxBatchesPerWorker ?? null;
  if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 1000)) throw badRequest("Batches per worker: 1 to 1000, or leave it empty.");
  return {
    summary: text(input.summary, 160, "Summary"),
    category,
    tags: list(input.tags, 24, "Tags"),
    organization: text(input.organization, 80, "Organisation"),
    website: link(input.website, "Website"),
    guidelinesUrl: link(input.guidelinesUrl, "Guidelines link"),
    contact: text(input.contact, 120, "Contact"),
    internalNote: text(input.internalNote, 500, "Internal note"),
    languages: list(input.languages, 24, "Languages"),
    sensitive: input.sensitive === true,
    visibility,
    closesAt,
    maxBatchesPerWorker: cap,
  };
}

/** Details from stored JSON, with defaults for anything missing (a project made before the field existed). */
export function readDetails(json: string | null | undefined): ProjectDetails {
  if (!json) return { ...EMPTY_DETAILS };
  const d = { ...EMPTY_DETAILS, ...(JSON.parse(json) as Partial<ProjectDetails>) };
  // A category that is no longer offered (2026-12-04: "data-collection") reads as not set.
  if (d.category !== null && !CATEGORIES.includes(d.category)) d.category = null;
  return d;
}

/** What workers see: everything but the internal note. */
export function publicDetails(d: ProjectDetails): PublicDetails {
  const { internalNote: _note, ...rest } = d;
  return rest;
}

/** The quality and time settings a requester may choose; the others keep TaskFiber's published defaults. */
export interface SettingsInput {
  qualificationPass?: number;
  minAccuracy?: number;
  batchMinutes?: number;
}

export function validSettings(input: SettingsInput): QcSettings {
  const s: QcSettings = { ...DEFAULT_SETTINGS };
  if (input.qualificationPass !== undefined) {
    const p = input.qualificationPass;
    if (!Number.isInteger(p) || p < 6 || p > s.qualificationItems) throw badRequest(`Correct answers to pass the test: 6 to ${s.qualificationItems}.`);
    s.qualificationPass = p;
  }
  if (input.minAccuracy !== undefined) {
    const a = input.minAccuracy;
    // At most the high-trust threshold (90%), so the medium-trust band still exists.
    if (!Number.isFinite(a) || a < 0.6 || a > s.highTrust + 1e-9) throw badRequest("Minimum accuracy: 60% to 90%.");
    s.minAccuracy = Math.round(a * 100) / 100;
  }
  if (input.batchMinutes !== undefined) {
    const m = input.batchMinutes;
    if (!Number.isInteger(m) || m < 15 || m > 120) throw badRequest("Time per batch: 15 to 120 minutes.");
    s.batchTtlMs = m * 60_000;
  }
  return s;
}
