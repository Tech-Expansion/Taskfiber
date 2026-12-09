import { describe, expect, it } from "vitest";
import { DEFAULT_QUERY, filterProjects, isNew, NEW_FOR_MS } from "~/components/work/project-filter";
import type { WorkerProject } from "~/components/work/worker-side";

const DAY = 86_400_000;

function project(id: string, o: Partial<WorkerProject> & { status?: WorkerProject["standing"]["status"]; tags?: string[] } = {}): WorkerProject {
  return {
    id,
    title: o.title ?? `Project ${id}`,
    taskType: o.taskType ?? "pairwise",
    labelSet: ["A", "B"],
    instructions: "",
    price: o.price ?? "50000000",
    standing: { status: o.status ?? "none", accuracy: null, tier: null },
    itemsForYou: o.itemsForYou ?? 10,
    progress: { done: 0, total: 10 },
    createdAt: o.createdAt ?? 0,
    openBatchId: null,
    batchSize: 20,
    requester: { name: "Lab", fundedProjects: 1, paidToWorkers: "0", payouts: 0 },
    details: {
      summary: "",
      category: null,
      tags: o.tags ?? [],
      organization: "",
      website: null,
      guidelinesUrl: null,
      contact: "",
      languages: [],
      sensitive: false,
      visibility: "public",
      closesAt: null,
      maxBatchesPerWorker: null,
    },
    rules: { qualificationPass: 8, qualificationItems: 10, minAccuracy: 0.8, batchMinutes: 30, suggestions: false },
  };
}

const ids = (list: WorkerProject[]) => list.map((p) => p.id);

describe("filterProjects", () => {
  const list = [
    project("old", { createdAt: 1 * DAY, price: "20000000" }),
    project("new", { createdAt: 3 * DAY, taskType: "image", status: "active", tags: ["cats"] }),
    project("done", { createdAt: 5 * DAY, itemsForYou: 0 }),
    project("blocked", { createdAt: 4 * DAY, status: "blocked", price: "90000000" }),
  ];

  it("shows by default only projects with work for this worker, newest first", () => {
    expect(ids(filterProjects(list, DEFAULT_QUERY))).toEqual(["new", "old"]);
  });

  it("keeps projects without work last whatever the order, and sorts by pay or work left", () => {
    expect(ids(filterProjects(list, { ...DEFAULT_QUERY, standing: "all", sort: "pay" }))).toEqual(["new", "old", "blocked", "done"]);
    const more = [project("a", { itemsForYou: 3, createdAt: 2 }), project("b", { itemsForYou: 30, createdAt: 1 })];
    expect(ids(filterProjects(more, { ...DEFAULT_QUERY, sort: "work-left" }))).toEqual(["b", "a"]);
  });

  it("filters by task type, standing and search words (title, tags)", () => {
    expect(ids(filterProjects(list, { ...DEFAULT_QUERY, standing: "all", taskType: "image" }))).toEqual(["new"]);
    expect(ids(filterProjects(list, { ...DEFAULT_QUERY, standing: "qualified" }))).toEqual(["new"]);
    expect(ids(filterProjects(list, { ...DEFAULT_QUERY, standing: "new-to-me" }))).toEqual(["old", "done"]);
    expect(ids(filterProjects(list, { ...DEFAULT_QUERY, standing: "all", search: "CATS project" }))).toEqual(["new"]);
  });
});

describe("isNew", () => {
  it("marks projects posted in the last three days", () => {
    expect(isNew({ createdAt: 10 * DAY }, 10 * DAY + NEW_FOR_MS - 1)).toBe(true);
    expect(isNew({ createdAt: 10 * DAY }, 10 * DAY + NEW_FOR_MS)).toBe(false);
  });
});
