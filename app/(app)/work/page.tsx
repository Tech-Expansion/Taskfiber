"use client";

import Link from "next/link";
import { AccountGate } from "~/components/app/account-gate";
import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Bar, Pager, Segmented, Select, StatusBadge, usePaged, usePoll } from "~/components/app/kit";
import { PageHeader } from "~/components/app/section-nav";
import { DEFAULT_QUERY, canWork, filterProjects, isNew, type ProjectQuery, type SortKey, type StandingFilter } from "~/components/work/project-filter";
import { cn } from "~/lib/utils";
import { STANDING, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { ckb, pct } from "~/lib/format";
import { Amount } from "~/components/app/ckb-mark";
import { ProjectFlags } from "~/components/work/project-facts";
import { TASK_NAMES, TASK_TYPES, type TaskType } from "~/server/domain/categories";

export default function WorkPage() {
  return (
    <AccountGate role="worker">
      <WorkHome />
    </AccountGate>
  );
}

const PAGE_SIZE = 8;
/** The list's columns on a laptop: project, pay, the worker's status, work left, the next step. */
const COLS = "xl:grid-cols-[minmax(0,1fr)_8.5rem_9.5rem_9rem_8.5rem]";

/** What the row's button says: the worker's next step on this project. */
function nextStep(p: WorkerProject): string {
  switch (p.standing.status) {
    case "none":
      return "Take the test";
    case "qualifying":
      return "Finish the test";
    case "active":
      return p.openBatchId ? "Continue batch" : p.itemsForYou > 0 ? "Get a batch" : "View";
    default:
      return "View";
  }
}

function WorkHome() {
  const projects = usePoll(() => api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects), 8_000);
  const [query, setQuery] = useState<ProjectQuery>(DEFAULT_QUERY);
  const shown = useMemo(() => (projects.data ? filterProjects(projects.data, query) : null), [projects.data, query]);
  const paged = usePaged(shown, PAGE_SIZE);
  const set = (patch: Partial<ProjectQuery>) => {
    setQuery((q) => ({ ...q, ...patch }));
    paged.setPage(1);
  };
  const all = projects.data ?? [];
  const now = Date.now();
  const batchSize = projects.data?.[0]?.batchSize ?? 20;
  return (
    <div className="tf-in">
      <PageHeader
        title="Find work"
        description={
          <>
            Batches of {batchSize} items, two of them hidden check items. Get both right and keep your accuracy at 80% or more, and the whole batch is paid to
            your Fiber node within seconds.
          </>
        }
      />
      <div className="space-y-3" data-project-filters>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-1 basis-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={query.search}
              onChange={(e) => set({ search: e.target.value })}
              placeholder="Search projects"
              aria-label="Search projects"
              className="min-h-10 w-full rounded-lg border border-white/15 bg-card/70 py-2 pl-10 pr-4 text-base text-white outline-none placeholder:text-white/40 focus:border-red-400 sm:pointer-fine:text-sm"
            />
          </label>
          <Select label="Task type" value={query.taskType} onChange={(v) => set({ taskType: v as TaskType | "all" })}>
            <option value="all">All task types</option>
            {TASK_TYPES.map((t) => (
              <option key={t} value={t}>
                {TASK_NAMES[t]}
              </option>
            ))}
          </Select>
          <Select label="Sort" value={query.sort} onChange={(v) => set({ sort: v as SortKey })}>
            <option value="newest">Newest first</option>
            <option value="pay">Best pay per label</option>
            <option value="work-left">Most work left</option>
          </Select>
        </div>
        <Segmented<StandingFilter>
          label="Show"
          value={query.standing}
          onChange={(v) => set({ standing: v })}
          options={[
            { value: "open", label: "Work for me", count: all.filter(canWork).length },
            { value: "qualified", label: "Qualified", count: all.filter((p) => p.standing.status === "active").length },
            { value: "new-to-me", label: "Not tried yet", count: all.filter((p) => p.standing.status === "none").length },
            { value: "all", label: "All", count: all.length },
          ]}
        />
      </div>

      <div className="mt-5 overflow-hidden rounded-xl border border-white/10 bg-card/60">
        <div className={cn("hidden gap-4 border-b border-white/10 px-4 py-2.5 text-xs font-medium text-muted-foreground xl:grid", COLS)}>
          <span>Project</span>
          <span className="text-right">Pay per label</span>
          <span>Your status</span>
          <span>Work left</span>
          <span className="sr-only">Next step</span>
        </div>
        {projects.data?.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No open projects right now. Come back soon.</p>}
        {all.length > 0 && shown?.length === 0 && (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            No project matches.{" "}
            <button type="button" className="text-white underline underline-offset-4" onClick={() => set(DEFAULT_QUERY)}>
              Clear the filters
            </button>
          </p>
        )}
        <ul className="divide-y divide-white/10">
          {paged.rows.map((p) => {
            const s = STANDING[p.standing.status];
            const perBatch = BigInt(p.price) * BigInt(p.batchSize);
            const go = canWork(p);
            return (
              <li key={p.id}>
                <Link href={`/work/${p.id}`} className={cn("group grid gap-3 px-4 py-4 transition-colors hover:bg-white/[0.04] xl:items-center xl:gap-4", COLS)}>
                  <div className="min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 truncate text-[15px] font-semibold text-white group-hover:text-accent">{p.title}</span>
                      {isNew(p, now) && <span className="rounded-md bg-sky-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-sky-100">New</span>}
                      <ProjectFlags details={p.details} />
                    </div>
                    <div className="mt-1 truncate text-xs text-muted-foreground">
                      {TASK_NAMES[p.taskType]} · by {p.details.organization || p.requester.name}
                      {p.details.summary ? ` · ${p.details.summary}` : ""}
                    </div>
                  </div>
                  {/* Below 1280 px: pay and status share a line, then progress and the button (display: contents at xl). */}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 xl:contents">
                    <div className="flex items-baseline gap-2 xl:block xl:text-right">
                      <div className="text-[15px] font-semibold tabular text-white">
                        <Amount value={ckb(p.price, 4)} currency={p.currency ?? "CKB"} />
                      </div>
                      <div className="text-xs text-muted-foreground">
                        up to <Amount value={ckb(perBatch, 2)} currency={p.currency ?? "CKB"} /> a batch
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 xl:block xl:space-y-1">
                      <StatusBadge tone={s.tone}>{s.text}</StatusBadge>
                      {p.standing.accuracy !== null && (
                        <div className="text-xs text-muted-foreground">
                          {pct(p.standing.accuracy)} accuracy{p.standing.tier && p.standing.tier !== "blocked" ? ` · ${p.standing.tier} trust` : ""}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 xl:contents">
                    <div className="min-w-0 basis-56 xl:basis-auto" data-project-progress={`${p.progress.done}/${p.progress.total}`}>
                      <div className="mb-1.5 text-xs text-muted-foreground">
                        <span className="font-medium tabular text-white">{p.itemsForYou}</span> for you · {p.progress.done}/{p.progress.total} done
                      </div>
                      <Bar tone="neutral" value={p.progress.done} max={p.progress.total} />
                    </div>
                    <div className="xl:text-right">
                      <span
                        className={cn(
                          "inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full border px-3.5 text-sm transition-colors",
                          go ? "border-white/25 text-white group-hover:border-red-400" : "border-white/10 text-muted-foreground",
                        )}
                      >
                        {nextStep(p)}
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      <Pager
        className="mt-4"
        page={paged.page}
        pages={paged.pages}
        onPage={(p) => {
          paged.setPage(p);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
      <p className="mt-6 text-xs text-muted-foreground">
        Payouts and their receipts are on <Link href="/work/earnings" className="text-white underline underline-offset-4">Earnings</Link>.
      </p>
    </div>
  );
}
