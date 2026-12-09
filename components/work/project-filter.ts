import type { WorkerProject } from "~/components/work/worker-side";
import type { TaskType } from "~/server/domain/categories";

/**
 * The project list's filters and order. Pure, so it is
 * unit-tested; the page keeps the choices in its state.
 */
export type StandingFilter = "all" | "open" | "qualified" | "new-to-me";
export type SortKey = "newest" | "pay" | "work-left";

export interface ProjectQuery {
  search: string;
  taskType: TaskType | "all";
  standing: StandingFilter;
  sort: SortKey;
}

export const DEFAULT_QUERY: ProjectQuery = { search: "", taskType: "all", standing: "open", sort: "newest" };

/** A project posted in the last three days is marked "New". */
export const NEW_FOR_MS = 3 * 86_400_000;

export const isNew = (p: Pick<WorkerProject, "createdAt">, now: number): boolean => now - p.createdAt < NEW_FOR_MS;

/** Whether this worker can still do something here: work left, and not failed or blocked. */
export const canWork = (p: WorkerProject): boolean => p.itemsForYou > 0 && p.standing.status !== "failed" && p.standing.status !== "blocked";

function matches(p: WorkerProject, q: ProjectQuery): boolean {
  if (q.taskType !== "all" && p.taskType !== q.taskType) return false;
  if (q.standing === "open" && !canWork(p)) return false;
  if (q.standing === "qualified" && p.standing.status !== "active") return false;
  if (q.standing === "new-to-me" && p.standing.status !== "none") return false;
  const words = q.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [p.title, p.details.summary, p.details.organization, p.requester.name, ...p.details.tags].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

export function filterProjects(projects: WorkerProject[], q: ProjectQuery): WorkerProject[] {
  const list = projects.filter((p) => matches(p, q));
  const by: Record<SortKey, (a: WorkerProject, b: WorkerProject) => number> = {
    newest: (a, b) => b.createdAt - a.createdAt,
    pay: (a, b) => Number(BigInt(b.price) - BigInt(a.price)) || b.createdAt - a.createdAt,
    "work-left": (a, b) => b.itemsForYou - a.itemsForYou || b.createdAt - a.createdAt,
  };
  // Projects with work for this worker first, whatever the order: a finished one is rarely what anyone looks for.
  return list.sort((a, b) => Number(canWork(b)) - Number(canWork(a)) || by[q.sort](a, b));
}
