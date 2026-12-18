import type { RequesterDetails, RequesterRules } from "~/components/requester/details-panel";
import type { Currency } from "~/server/domain/assets";
import type { TaskType } from "~/server/domain/categories";
import type { ImagePayload, PairwisePayload, TextPayload } from "~/server/services/projects";
import type { ResultRow as ServerResultRow } from "~/server/services/results";

/** A project as GET /api/projects/:id shows it to its requester. */
export interface Dashboard {
  project: {
    id: string;
    title: string;
    taskType: TaskType;
    labelSet: string[];
    status: "funding" | "active" | "closing" | "closed";
    /** Per label, in `currency`. */
    price: string;
    /** What the project is priced, funded and paid out in (absent from servers before RUSD: CKB). */
    currency?: Currency;
    instructions: string;
    details: RequesterDetails;
    settings: RequesterRules;
  };
  counts: { items: number; gold: number; open: number; final: number; needsReview: number; released: number; labelsValid: number; labelsPaid: number };
  escrow: { funded: string; reserved: string; rewards: string; fees: string; refunded: string; available: string };
  estimate: { expectedLabels: number; labels: string; goldOverhead: string; rewards: string; fee: string; total: string };
  workers: { qualifying: number; active: number; blocked: number; failed: number };
  batches: { open: number; passed: number; failed: number; expired: number };
  fundings: { id: string; invoice: string; amount: string; expiresAt: number; status: "open" | "paid" | "expired" }[];
  payouts: { paid: number; pending: number };
  model: { agreed: number; compared: number } | null;
}

export const currencyOf = (d: Dashboard): Currency => d.project.currency ?? "CKB";

/** The server's row, with the payload flattened so the tables can read whichever fields the task type has. */
export type ResultRow = Omit<ServerResultRow, "payload"> & { payload: Partial<PairwisePayload & ImagePayload & TextPayload> };

export interface ProjectData {
  dashboard: Dashboard;
  review: ResultRow[];
  events: { id: number; at: number; level: string; kind: string; data: string | null }[];
  refunds: { id: string; amount: string; status: string; paymentHash: string | null; preimage: string | null; lastError: string | null; paidAt: number | null }[];
}
