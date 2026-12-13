"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { Bar, BtnLink, Pager, Segmented, StatusBadge, usePaged, usePoll } from "~/components/app/kit";
import { PageHeader } from "~/components/app/section-nav";
import { Amount } from "~/components/app/ckb-mark";
import { PROJECT_STATUS, type ProjectRow } from "~/components/requester/project-row";
import { api } from "~/lib/api";
import { ckb } from "~/lib/format";
import { cn } from "~/lib/utils";
import { TASK_NAMES } from "~/server/domain/categories";

export default function RequesterPage() {
  return (
    <AccountGate role="requester">
      <RequesterHome />
    </AccountGate>
  );
}

/** The list's columns on a laptop: project, state, funded, spent, available, the budget used. */
const COLS = "xl:grid-cols-[minmax(0,1fr)_9.5rem_6.5rem_6.5rem_6.5rem_1.5rem]";

function RequesterHome() {
  const { demo } = useAccount();
  const { data } = usePoll(() => api<{ projects: ProjectRow[] }>("/api/projects").then((r) => r.projects), 6_000);
  // Filters and pages: by state, by name, newest first.
  const [status, setStatus] = useState<ProjectRow["status"] | "all">("all");
  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (data ?? [])
      .filter((p) => (status === "all" || p.status === status || (status === "closed" && p.status === "closing")) && words.every((w) => p.title.toLowerCase().includes(w)))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [data, status, search]);
  const paged = usePaged(shown, 8);
  const count = (s: ProjectRow["status"]) => (data ?? []).filter((p) => p.status === s || (s === "closed" && p.status === "closing")).length;
  return (
    <div className="tf-in">
      <PageHeader
        title="Projects"
        description={
          <>
            Fund once over Fiber. Workers are paid per batch that passes hidden checks; you see each result only after its worker is paid, and get back what
            you did not spend.{" "}
            <Link href="/developers" className="text-white/85 underline decoration-white/30 underline-offset-4 hover:text-red-300">
              Working from code? Use the API.
            </Link>
          </>
        }
        actions={
          demo ? (
            <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">Shared demo requester: read-only. Exit (top right) to start your own project.</p>
          ) : (
            <BtnLink href="/requester/new" tone="primary" chevron>
              New project
            </BtnLink>
          )
        }
      />
      {(data?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-request-filters>
          <Segmented<ProjectRow["status"] | "all">
            label="Show"
            value={status}
            onChange={(v) => {
              setStatus(v);
              paged.setPage(1);
            }}
            options={[
              { value: "all", label: "All", count: data?.length ?? 0 },
              { value: "active", label: "Live", count: count("active") },
              { value: "funding", label: "Waiting for funding", count: count("funding") },
              { value: "closed", label: "Closed", count: count("closed") },
            ]}
          />
          <label className="relative ml-auto min-w-0 basis-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                paged.setPage(1);
              }}
              placeholder="Search your projects"
              aria-label="Search your projects"
              className="min-h-10 w-full rounded-lg border border-white/15 bg-card/70 py-2 pl-10 pr-4 text-base text-white outline-none placeholder:text-white/40 focus:border-red-400 sm:pointer-fine:text-sm"
            />
          </label>
        </div>
      )}
      <div className="mt-5 overflow-hidden rounded-xl border border-white/10 bg-card/60">
        <div className={cn("hidden gap-4 border-b border-white/10 px-4 py-2.5 text-xs font-medium text-muted-foreground xl:grid", COLS)}>
          <span>Project</span>
          <span>State</span>
          <span className="text-right">Funded</span>
          <span className="text-right">Spent</span>
          <span className="text-right">Available</span>
          <span />
        </div>
        {data?.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No projects yet.</p>}
        {(data?.length ?? 0) > 0 && shown.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No project matches.</p>}
        <ul className="divide-y divide-white/10">
          {paged.rows.map((p) => {
            const spent = BigInt(p.escrow.rewards) + BigInt(p.escrow.fees);
            const funded = BigInt(p.escrow.funded);
            const money = (label: string, v: bigint | string) => (
              <div className="flex items-baseline justify-between gap-2 xl:block xl:text-right">
                <span className="block text-xs text-muted-foreground xl:hidden">{label}</span>
                <span className="text-sm font-medium tabular text-white">
                  <Amount value={ckb(v, 2)} currency={p.currency ?? "CKB"} />
                </span>
              </div>
            );
            return (
              <li key={p.id}>
                <Link href={`/requester/${p.id}`} className={cn("group grid gap-3 px-4 py-4 transition-colors hover:bg-white/[0.04] xl:items-center xl:gap-4", COLS)}>
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-semibold text-white group-hover:text-accent">{p.title}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {TASK_NAMES[p.taskType]} · <Amount value={ckb(p.price, 4)} currency={p.currency ?? "CKB"} /> per label
                    </div>
                    <Bar className="mt-2 max-w-xs" value={Number(spent)} max={Number(funded || BigInt(p.estimate.total))} />
                  </div>
                  <div>
                    <StatusBadge tone={PROJECT_STATUS[p.status].tone}>{PROJECT_STATUS[p.status].text}</StatusBadge>
                  </div>
                  <div className="grid grid-cols-3 gap-4 xl:contents">
                    {money("Funded", funded)}
                    {money("Spent", spent)}
                    {money("Available", p.escrow.available)}
                  </div>
                  <ChevronRight className="hidden size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 xl:block" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      <Pager className="mt-4" page={paged.page} pages={paged.pages} onPage={paged.setPage} />
    </div>
  );
}
