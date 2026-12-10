"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { BtnLink, Pager, Panel, Segmented, StatusBadge, stickyAside, usePaged, usePoll, type DotTone } from "~/components/app/kit";
import { PageHeader } from "~/components/app/section-nav";
import { CkbAmount } from "~/components/app/ckb-mark";
import { CashOutPanel } from "~/components/node/cashout-panel";
import { NodePanel } from "~/components/node/node-panel";
import { HistoryPanel, PayoutSetupPanel, STANDING, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { ago, ckb, plural } from "~/lib/format";
import { cn } from "~/lib/utils";
import { TASK_NAMES, type TaskType } from "~/server/domain/categories";

/** server/services/views.ts MyWorkRow, as JSON. */
interface WorkRow {
  projectId: string;
  title: string;
  taskType: TaskType;
  projectStatus: "funding" | "active" | "closing" | "closed";
  standing: WorkerProject["standing"];
  batchesPassed: number;
  batchesFailed: number;
  earned: string;
  lastActiveAt: number;
}

/** GET /api/projects: the account's own projects as a requester. */
interface RequestRow {
  id: string;
  title: string;
  taskType: TaskType;
  status: "funding" | "active" | "closing" | "closed";
  createdAt: number;
  escrow: { funded: string; rewards: string; fees: string; refunded: string; available: string };
}

const REQUEST_STATUS: Record<RequestRow["status"], { text: string; tone: DotTone }> = {
  funding: { text: "Waiting for funding", tone: "warn" },
  active: { text: "Live", tone: "ok" },
  closing: { text: "Closing · refunding", tone: "busy" },
  closed: { text: "Closed", tone: "idle" },
};

type Tab = "work" | "requests" | "payouts";
const PAGE = 6;

export default function DashboardPage() {
  return (
    <AccountGate role="worker">
      <Dashboard />
    </AccountGate>
  );
}

/**
 * One account at a glance (after testers' feedback, 2026-12-08/09): totals; the projects it worked on, the projects it
 * requested and its payouts, as tabs with pages; and on the right, everything about its Fiber node in one card (the node,
 * its wallet and channels, the payout channel, cash-out), which stays in view while the lists scroll.
 */
function Dashboard() {
  const { account } = useAccount();
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 4_000);
  const work = usePoll(() => api<{ work: WorkRow[] }>("/api/me/work").then((r) => r.work), 8_000);
  const requests = usePoll(() => api<{ projects: RequestRow[] }>("/api/projects").then((r) => r.projects), 8_000);
  const [picked, setPicked] = useState<Tab | null>(null);
  const qualified = !!work.data?.some((w) => w.standing.status === "active" || w.standing.status === "blocked");
  const requester = (requests.data?.length ?? 0) > 0;
  const spent = (requests.data ?? []).reduce((s, p) => s + BigInt(p.escrow.rewards) + BigInt(p.escrow.fees), 0n);
  const payouts = earnings.data?.transfers.filter((t) => t.kind === "payout").length ?? 0;
  // The first tab with something in it, until the visitor picks one.
  const tab: Tab = picked ?? ((work.data?.length ?? 0) > 0 ? "work" : requester ? "requests" : "work");

  return (
    <div className="space-y-8">
      <PageHeader
        className="mb-0 tf-in"
        title="Dashboard"
        description={`${account ? `${account.name} · ` : ""}your work, your requests and your Fiber node in one place.`}
        actions={
          <>
            <BtnLink href="/work" tone="outline" size="sm">
              Find work
            </BtnLink>
            <BtnLink href="/requester" tone="outline" size="sm">
              Your projects
            </BtnLink>
          </>
        }
      />

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Totals">
        <Total label="Paid to your node" value={earnings.data ? <CkbAmount value={ckb(earnings.data.earnings.paid, 2)} /> : "—"} sub={earnings.data ? plural(earnings.data.earnings.payouts, "payout") : undefined} />
        <Total label="On its way" value={earnings.data ? <CkbAmount value={ckb(earnings.data.earnings.pending, 2)} /> : "—"} sub="0% fee for workers" />
        <Total label="Projects worked on" value={work.data ? work.data.length : "—"} sub={work.data ? plural(work.data.reduce((s, w) => s + w.batchesPassed, 0), "batch passed", "batches passed") : undefined} />
        <Total label="Projects requested" value={requests.data ? requests.data.length : "—"} sub={requests.data ? <>paid out <CkbAmount value={ckb(spent, 2)} /></> : undefined} />
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          <Segmented<Tab>
            label="Show"
            value={tab}
            onChange={setPicked}
            options={[
              { value: "work", label: "Work you did", count: work.data?.length },
              { value: "requests", label: "Your requests", count: requests.data?.length },
              { value: "payouts", label: "Payouts", count: payouts },
            ]}
          />
          {tab === "work" && <WorkList rows={work.data} />}
          {tab === "requests" && <RequestList rows={requests.data} />}
          {tab === "payouts" && <HistoryPanel data={earnings.data} pageSize={PAGE} />}
        </div>

        <aside className={cn("order-first lg:order-none", stickyAside)}>
          <NodePanel purpose={requester && !qualified ? "requester" : "worker"}>
            {qualified && <PayoutSetupPanel bare qualified earnings={earnings.data} />}
            <CashOutPanel bare />
          </NodePanel>
        </aside>
      </div>
    </div>
  );
}

function WorkList({ rows }: { rows: WorkRow[] | null }) {
  const paged = usePaged(rows, PAGE);
  return (
    <Panel label="Work you did">
      {rows === null ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          None yet.{" "}
          <Link href="/work" className="text-white underline decoration-white/30 underline-offset-4 hover:text-red-300">
            Pick a project
          </Link>{" "}
          and pass its qualification test to start.
        </p>
      ) : (
        <ul className="divide-y divide-white/10" data-dashboard-work>
          {paged.rows.map((w) => {
            const s = STANDING[w.standing.status];
            const open = w.projectStatus === "active";
            return (
              <li key={w.projectId} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {open ? (
                      <Link href={`/work/${w.projectId}`} className="truncate font-semibold text-white hover:text-red-300">
                        {w.title}
                      </Link>
                    ) : (
                      <span className="truncate font-semibold text-white/80">{w.title}</span>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {TASK_NAMES[w.taskType]}
                      {open ? "" : " · closed"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <StatusBadge tone={s.tone}>{s.text}</StatusBadge>
                    <span>{plural(w.batchesPassed, "batch passed", "batches passed")}</span>
                    {w.batchesFailed > 0 && <span>{w.batchesFailed} not paid</span>}
                    <span>{ago(w.lastActiveAt)}</span>
                  </div>
                </div>
                <div className="text-xs text-muted-foreground sm:text-right">
                  <div className="font-display text-xl tabular text-white">
                    <CkbAmount value={ckb(w.earned, 2)} />
                  </div>
                  earned
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={paged.page} pages={paged.pages} onPage={paged.setPage} />
    </Panel>
  );
}

function RequestList({ rows }: { rows: RequestRow[] | null }) {
  const sorted = rows ? [...rows].sort((a, b) => b.createdAt - a.createdAt) : null;
  const paged = usePaged(sorted, PAGE);
  return (
    <Panel
      label="Your requests"
      right={
        <BtnLink href="/requester/new" size="sm" tone="ghost" className="-my-2 -mr-3">
          New project
        </BtnLink>
      }
    >
      {sorted === null ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">None yet. Start a project to have work labelled.</p>
      ) : (
        <ul className="divide-y divide-white/10" data-dashboard-requests>
          {paged.rows.map((p) => {
            const st = REQUEST_STATUS[p.status];
            const paidOut = BigInt(p.escrow.rewards) + BigInt(p.escrow.fees);
            const refunded = BigInt(p.escrow.refunded) > 0n;
            return (
              <li key={p.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Link href={`/requester/${p.id}`} className="truncate font-semibold text-white hover:text-red-300">
                      {p.title}
                    </Link>
                    <span className="text-xs text-muted-foreground">{TASK_NAMES[p.taskType]}</span>
                  </div>
                  <StatusBadge tone={st.tone}>{st.text}</StatusBadge>
                </div>
                <div className="grid grid-cols-3 gap-4 text-xs text-muted-foreground sm:text-right">
                  <div>
                    <div className="font-display text-base tabular text-white">{ckb(p.escrow.funded, 2)}</div>
                    funded
                  </div>
                  <div>
                    <div className="font-display text-base tabular text-white">{ckb(paidOut, 2)}</div>
                    paid out
                  </div>
                  <div>
                    <div className="font-display text-base tabular text-white">{ckb(refunded ? p.escrow.refunded : p.escrow.available, 2)}</div>
                    {refunded ? "refunded" : "available"}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={paged.page} pages={paged.pages} onPage={paged.setPage} />
    </Panel>
  );
}

/** One total in the row at the top, as on the project and earnings pages. */
function Total({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-card/60 px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 truncate text-2xl font-semibold tabular text-white">{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
