import type { DotTone } from "~/components/app/kit";
import type { TaskType } from "~/server/domain/categories";

/** A requester's project as GET /api/projects lists it. */
export interface ProjectRow {
  id: string;
  title: string;
  taskType: TaskType;
  status: "funding" | "active" | "closing" | "closed";
  /** Per label, in `currency`. */
  price: string;
  /** What the project is priced and paid in (absent from servers before RUSD: CKB). */
  currency?: "CKB" | "RUSD";
  createdAt: number;
  escrow: { funded: string; reserved: string; rewards: string; fees: string; refunded: string; available: string };
  estimate: { total: string; expectedLabels: number };
}

export const PROJECT_STATUS: Record<ProjectRow["status"], { text: string; tone: DotTone }> = {
  funding: { text: "Waiting for funding", tone: "warn" },
  active: { text: "Live", tone: "ok" },
  closing: { text: "Closing · refunding", tone: "busy" },
  closed: { text: "Closed", tone: "idle" },
};
