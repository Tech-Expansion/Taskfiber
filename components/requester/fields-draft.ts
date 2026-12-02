import type { Category } from "~/server/domain/categories";
import { DEFAULT_SETTINGS } from "~/server/domain/config";

/**
 * The new-project form's extra fields as typed (strings, as inputs hold them), and how they become the API's `details`
 * and `quality` (app/api/projects/route.ts; the server checks them in server/domain/details.ts).
 */
export interface FieldsDraft {
  summary: string;
  category: Category | "";
  tags: string;
  organization: string;
  website: string;
  guidelinesUrl: string;
  contact: string;
  internalNote: string;
  languages: string;
  sensitive: boolean;
  visibility: "public" | "unlisted";
  /** A datetime-local value ("2026-12-20T18:00"), or empty. */
  closesOn: string;
  maxBatches: string;
  qualificationPass: number;
  minAccuracy: number;
  batchMinutes: number;
}

export const EMPTY_DRAFT: FieldsDraft = {
  summary: "",
  category: "",
  tags: "",
  organization: "",
  website: "",
  guidelinesUrl: "",
  contact: "",
  internalNote: "",
  languages: "",
  sensitive: false,
  visibility: "public",
  closesOn: "",
  maxBatches: "",
  qualificationPass: DEFAULT_SETTINGS.qualificationPass,
  minAccuracy: DEFAULT_SETTINGS.minAccuracy,
  batchMinutes: DEFAULT_SETTINGS.batchTtlMs / 60_000,
};

const split = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function draftToRequest(d: FieldsDraft) {
  return {
    details: {
      summary: d.summary,
      category: d.category || null,
      tags: split(d.tags),
      organization: d.organization,
      website: d.website,
      guidelinesUrl: d.guidelinesUrl,
      contact: d.contact,
      internalNote: d.internalNote,
      languages: split(d.languages),
      sensitive: d.sensitive,
      visibility: d.visibility,
      closesAt: d.closesOn ? new Date(d.closesOn).getTime() : null,
      maxBatchesPerWorker: d.maxBatches.trim() ? Number(d.maxBatches) : null,
    },
    quality: { qualificationPass: d.qualificationPass, minAccuracy: d.minAccuracy, batchMinutes: d.batchMinutes },
  };
}
