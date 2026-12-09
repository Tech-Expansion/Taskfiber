"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { Bar, BtnLink, Display, Eyebrow, Pager, Segmented, StatusBadge, usePaged, usePoll, type DotTone } from "~/components/app/kit";
import { api } from "~/lib/api";
import { ckb } from "~/lib/format";
import { TASK_NAMES, type TaskType } from "~/server/domain/categories";

interface ProjectRow {
  id: string;
  title: string;
  taskType: TaskType;
  status: "funding" | "active" | "closing" | "closed";
  price: string;
  createdAt: number;
  escrow: { funded: string; reserved: string; rewards: string; fees: string; refunded: string; available: string };
  estimate: { total: string; expectedLabels: number };
}

const STATUS: Record<ProjectRow["status"], { text: string; tone: DotTone }> = {
  funding: { text: "Waiting for funding", tone: "warn" },
  active: { text: "Live", tone: "ok" },
  closing: { text: "Closing · refunding", tone: "busy" },
  closed: { text: "Closed", tone: "idle" },
};

export default function RequesterPage() {
  return (
    <AccountGate role="requester">
      <RequesterHome />
    </AccountGate>
  );
}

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
  const paged = usePaged(shown, 6);
  const count = (s: ProjectRow["status"]) => (data ?? []).filter((p) => p.status === s || (s === "closed" && p.status === "closing")).length;
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-6 tf-in">
        <div>
          <Eyebrow>Your projects</Eyebrow>
          <Display className="mt-3 text-4xl md:text-6xl">LABELS, VERIFIED</Display>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Fund once over Fiber. Workers are paid per batch that passes hidden checks; you see each result only after its worker
            is paid, and get back what you did not spend.
          </p>
          <Link href="/developers" className="mt-2 inline-flex min-h-11 items-center text-sm text-white/80 underline decoration-white/30 underline-offset-4 hover:text-red-300">
            Working from code? Use the API and webhooks
          </Link>
        </div>
        {demo ? (
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            Shared demo requester: read-only. Exit (top right) to start your own project.
          </p>
        ) : (
          <BtnLink href="/requester/new" tone="primary" size="lg" chevron>
            New project
          </BtnLink>
        )}
      </div>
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
              className="min-h-10 w-full rounded-full border border-white/15 bg-card/70 py-2 pl-10 pr-4 text-base text-white outline-none placeholder:text-white/40 focus:border-red-400 sm:pointer-fine:text-sm"
            />
          </label>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {data?.length === 0 && <p className="text-sm text-muted-foreground">No projects yet.</p>}
        {(data?.length ?? 0) > 0 && shown.length === 0 && <p className="text-sm text-muted-foreground">No project matches.</p>}
        {paged.rows.map((p) => {
          const spent = BigInt(p.escrow.rewards) + BigInt(p.escrow.fees);
          const funded = BigInt(p.escrow.funded);
          return (
            <Link key={p.id} href={`/requester/${p.id}`} className="glass rounded-2xl group p-6 transition-all hover:-translate-y-0.5 hover:border-red-400/60 hover:glow-red">
              <Eyebrow tone="muted">{TASK_NAMES[p.taskType]}</Eyebrow>
              <div className="mt-2 font-sans font-semibold tracking-tight text-2xl group-hover:text-accent">{p.title}</div>
              <div className="mt-3">
                <StatusBadge tone={STATUS[p.status].tone}>{STATUS[p.status].text}</StatusBadge>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-4 text-xs text-muted-foreground">
                <div>
                  <div className="font-display text-xl text-foreground tabular">{ckb(funded, 2)}</div>funded
                </div>
                <div>
                  <div className="font-display text-xl text-foreground tabular">{ckb(spent, 2)}</div>spent
                </div>
                <div>
                  <div className="font-display text-xl text-foreground tabular">{ckb(p.escrow.available, 2)}</div>available
                </div>
              </div>
              <Bar className="mt-4" value={Number(spent)} max={Number(funded || BigInt(p.estimate.total))} />
            </Link>
          );
        })}
      </div>
      <Pager page={paged.page} pages={paged.pages} onPage={paged.setPage} />
    </div>
  );
}
