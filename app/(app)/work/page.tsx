"use client";

import Link from "next/link";
import { AccountGate } from "~/components/app/account-gate";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Display, Eyebrow, Pager, Segmented, Select, StatusBadge, stickyAside, usePaged, usePoll } from "~/components/app/kit";
import { DEFAULT_QUERY, canWork, filterProjects, isNew, type ProjectQuery, type SortKey, type StandingFilter } from "~/components/work/project-filter";
import { cn } from "~/lib/utils";
import { CashOutPanel } from "~/components/node/cashout-panel";
import { NodePanel } from "~/components/node/node-panel";
import { EarningsPanel, HistoryPanel, PayoutSetupPanel, STANDING, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { ckb, pct, plural } from "~/lib/format";
import { CkbAmount } from "~/components/app/ckb-mark";
import { ProjectFlags, ProjectMeta, ProjectProgress } from "~/components/work/project-facts";
import { TASK_NAMES, TASK_TYPES, type TaskType } from "~/server/domain/categories";

export default function WorkPage() {
  return (
    <AccountGate role="worker">
      <WorkHome />
    </AccountGate>
  );
}

function WorkHome() {
  const projects = usePoll(() => api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects), 8_000);
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 4_000);
  const qualified = !!projects.data?.some((p) => p.standing.status === "active" || p.standing.status === "blocked");
  const [query, setQuery] = useState<ProjectQuery>(DEFAULT_QUERY);
  const shown = useMemo(() => (projects.data ? filterProjects(projects.data, query) : null), [projects.data, query]);
  const paged = usePaged(shown, 5);
  const set = (patch: Partial<ProjectQuery>) => {
    setQuery((q) => ({ ...q, ...patch }));
    paged.setPage(1);
  };
  const all = projects.data ?? [];
  const now = Date.now();
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-8">
        <div className="tf-in">
          <Eyebrow>Work</Eyebrow>
          <Display className="mt-3 text-4xl md:text-6xl">PICK A PROJECT</Display>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Batches of {projects.data?.[0]?.batchSize ?? 20} items. Two of them are hidden check items. Get both right and keep your
            accuracy at 80% or more, and the whole batch is paid to your Fiber node within seconds.
          </p>
        </div>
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
                className="min-h-10 w-full rounded-full border border-white/15 bg-card/70 py-2 pl-10 pr-4 text-base text-white outline-none placeholder:text-white/40 focus:border-red-400 sm:pointer-fine:text-sm"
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
        <div className="grid gap-4">
          {projects.data?.length === 0 && <p className="text-sm text-muted-foreground">No open projects right now. Come back soon.</p>}
          {all.length > 0 && shown?.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No project matches.{" "}
              <button type="button" className="text-white underline underline-offset-4" onClick={() => set(DEFAULT_QUERY)}>
                Clear the filters
              </button>
            </p>
          )}
          {paged.rows.map((p, i) => {
            const s = STANDING[p.standing.status];
            const perBatch = BigInt(p.price) * BigInt(p.batchSize);
            return (
              <Link
                key={p.id}
                href={`/work/${p.id}`}
                className="glass rounded-2xl group relative grid gap-4 p-6 transition-all hover:-translate-y-0.5 hover:border-red-400/60 md:grid-cols-[1fr_auto] hover:glow-red"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Eyebrow tone="muted">
                      {String((paged.page - 1) * 5 + i + 1).padStart(2, "0")} / {TASK_NAMES[p.taskType]}
                    </Eyebrow>
                    {isNew(p, now) && <span className="rounded-md bg-sky-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-sky-100">New</span>}
                  </div>
                  <div className="mt-2 font-sans font-semibold tracking-tight text-2xl transition-colors group-hover:text-accent md:text-3xl">{p.title}</div>
                  {p.details.summary && <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">{p.details.summary}</p>}
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <StatusBadge tone={s.tone}>{s.text}</StatusBadge>
                    <ProjectFlags details={p.details} />
                    {p.standing.accuracy !== null && (
                      <span className="text-xs text-muted-foreground">
                        Accuracy <span className="font-medium text-white tabular">{pct(p.standing.accuracy)}</span>
                      </span>
                    )}
                    {p.standing.tier && p.standing.tier !== "blocked" && (
                      <span className="text-xs text-muted-foreground">
                        <span className="font-medium capitalize text-white">{p.standing.tier}</span> trust
                      </span>
                    )}
                  </div>
                  <ProjectProgress progress={p.progress} itemsForYou={p.itemsForYou} className="mt-4 max-w-xl" />
                  <div className="mt-3">
                    <ProjectMeta details={p.details} />
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    by {p.details.organization || p.requester.name} · {p.requester.fundedProjects} funded project{p.requester.fundedProjects === 1 ? "" : "s"} · <CkbAmount value={ckb(p.requester.paidToWorkers, 2)} /> paid to workers in {plural(p.requester.payouts, "payout")}
                  </div>
                </div>
                <div className="text-left md:text-right">
                  <div className="font-display text-3xl tabular text-white">
                    <CkbAmount value={ckb(p.price, 4)} />
                  </div>
                  <Eyebrow tone="muted">per label</Eyebrow>
                  <div className="mt-2 text-xs text-muted-foreground">up to <CkbAmount value={ckb(perBatch, 2)} /> per batch</div>
                </div>
              </Link>
            );
          })}
          <Pager page={paged.page} pages={paged.pages} onPage={(p) => {
            paged.setPage(p);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }} />
        </div>
        <HistoryPanel data={earnings.data} />
      </div>
      {/* On phones the node comes first: a new worker has to start it before anything is paid. */}
      <aside className={cn("order-first space-y-4 lg:order-none", stickyAside)}>
        <NodePanel purpose="worker" />
        <PayoutSetupPanel qualified={qualified} earnings={earnings.data} />
        <EarningsPanel data={earnings.data} />
        <CashOutPanel />
      </aside>
    </div>
  );
}
