"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { BtnLink, Pager, StatusBadge, stickyAside, usePaged, usePoll, type DotTone } from "~/components/app/kit";
import { PageHeader, SectionNav, tabListClass, tabTriggerClass, useHashTab, type SectionNavGroup } from "~/components/app/section-nav";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { PayoutsTable } from "~/components/work/payouts-table";
import { Amount } from "~/components/app/ckb-mark";
import { payoutCurrencies, STANDING, useAutoPayoutSetup, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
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
  /** In `currency`, the project's. */
  earned: string;
  currency?: "CKB" | "RUSD";
  lastActiveAt: number;
}

/** GET /api/projects: the account's own projects as a requester. */
interface RequestRow {
  id: string;
  title: string;
  taskType: TaskType;
  status: "funding" | "active" | "closing" | "closed";
  createdAt: number;
  /** What the project is priced and paid in; its escrow amounts are in it. */
  currency?: "CKB" | "RUSD";
  escrow: { funded: string; rewards: string; fees: string; refunded: string; available: string };
}

const REQUEST_STATUS: Record<RequestRow["status"], { text: string; tone: DotTone }> = {
  funding: { text: "Waiting for funding", tone: "warn" },
  active: { text: "Live", tone: "ok" },
  closing: { text: "Closing · refunding", tone: "busy" },
  closed: { text: "Closed", tone: "idle" },
};

export default function DashboardPage() {
  return (
    <AccountGate role="worker">
      <Dashboard />
    </AccountGate>
  );
}

/**
 * One account at a glance (after testers' feedback, 2026-12-08/09; laid out like the other pages on 2026-12-10): a column at
 * the left with the account's places; totals; then the projects it worked on, the projects it requested and its payouts,
 * as underlined tabs with tables. The Fiber node is in the header's node menu; the payout channel setup still starts
 * here once the account has qualified (useAutoPayoutSetup).
 */
function Dashboard() {
  const { account, demo } = useAccount();
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 4_000);
  const work = usePoll(() => api<{ work: WorkRow[] }>("/api/me/work").then((r) => r.work), 8_000);
  const requests = usePoll(() => api<{ projects: RequestRow[] }>("/api/projects").then((r) => r.projects), 8_000);
  const [picked, setPicked] = useHashTab<Tab>(TABS, "work");
  const [chosen, setChosen] = useState(false);
  useAutoPayoutSetup(payoutCurrencies(work.data));
  const requester = (requests.data?.length ?? 0) > 0;
  // What the account's projects paid out, per currency (CKB and RUSD do not add up).
  const spentIn = (c: "CKB" | "RUSD") =>
    (requests.data ?? []).filter((p) => (p.currency ?? "CKB") === c).reduce((s, p) => s + BigInt(p.escrow.rewards) + BigInt(p.escrow.fees), 0n);
  const rusdRequested = (requests.data ?? []).some((p) => p.currency === "RUSD");
  const rusdEarned = earnings.data?.earnings.byCurrency?.RUSD;
  const payouts = useMemo(() => earnings.data?.transfers.filter((t) => t.kind === "payout") ?? [], [earnings.data]);
  // The first tab with something in it, until the visitor picks one (or opens a link to a tab).
  const tab: Tab = chosen || picked !== "work" ? picked : (work.data?.length ?? 0) > 0 ? "work" : requester ? "requests" : "work";
  const titles = useMemo(() => new Map((work.data ?? []).map((w) => [w.projectId, w.title])), [work.data]);

  const groups: SectionNavGroup[] = [
    { title: "Account", items: [{ href: "/dashboard", label: "Overview", exact: true }, { href: "/work/earnings", label: "Earnings" }] },
    { title: "Work", items: [{ href: "/work", label: "Find work", exact: true }] },
    { title: "Request", items: [{ href: "/requester", label: "Your projects", exact: true }, ...(demo ? [] : [{ href: "/requester/new", label: "New project" }])] },
    { title: "Developers", items: [{ href: "/developers", label: "API and webhooks" }] },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[272px_minmax(0,1fr)] lg:gap-10">
      <aside className={cn("min-w-0", stickyAside)}>
        <SectionNav label="Account" groups={groups} />
      </aside>

      <div className="min-w-0 space-y-6">
        <PageHeader
          className="mb-0 tf-in"
          title="Dashboard"
          description={`${account ? `${account.name} · ` : ""}your work, your requests and your payouts in one place. Your Fiber node is behind the node button at the top.`}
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
          <Total
            label="Paid to your node"
            value={earnings.data ? <Amount value={ckb(earnings.data.earnings.paid, 2)} /> : "—"}
            sub={
              earnings.data ? (
                rusdEarned ? (
                  <>
                    and <Amount value={ckb(rusdEarned.paid, 2)} currency="RUSD" />
                  </>
                ) : (
                  plural(earnings.data.earnings.payouts, "payout")
                )
              ) : undefined
            }
          />
          <Total
            label="On its way"
            value={earnings.data ? <Amount value={ckb(earnings.data.earnings.pending, 2)} /> : "—"}
            sub={
              rusdEarned && BigInt(rusdEarned.pending) > 0n ? (
                <>
                  and <Amount value={ckb(rusdEarned.pending, 2)} currency="RUSD" />
                </>
              ) : (
                "0% fee for workers"
              )
            }
          />
          <Total label="Projects worked on" value={work.data ? work.data.length : "—"} sub={work.data ? plural(work.data.reduce((s, w) => s + w.batchesPassed, 0), "batch passed", "batches passed") : undefined} />
          <Total label="Projects requested" value={requests.data ? requests.data.length : "—"} sub={
              requests.data ? (
                <>
                  paid out <Amount value={ckb(spentIn("CKB"), 2)} />
                  {rusdRequested && (
                    <>
                      {" "}
                      and <Amount value={ckb(spentIn("RUSD"), 2)} currency="RUSD" />
                    </>
                  )}
                </>
              ) : undefined
            }
          />
        </section>

        <Tabs
          value={tab}
          onValueChange={(v) => {
            setChosen(true);
            setPicked(v as Tab);
          }}
          className="gap-5"
        >
          <TabsList aria-label="Dashboard" className={tabListClass}>
            {TABS.map((k) => {
              const n = k === "work" ? work.data?.length : k === "requests" ? requests.data?.length : earnings.data ? payouts.length : undefined;
              return (
                <TabsTrigger key={k} value={k} className={tabTriggerClass}>
                  {TAB_NAMES[k]}
                  {n !== undefined && <span className="text-xs text-muted-foreground tabular">{n}</span>}
                </TabsTrigger>
              );
            })}
          </TabsList>
          <TabsContent value="work">
            <WorkTable rows={work.data} />
          </TabsContent>
          <TabsContent value="requests">
            <RequestTable rows={requests.data} demo={demo} />
          </TabsContent>
          <TabsContent value="payouts">
            {payouts.length === 0 ? (
              <Empty>
                No payouts yet. <Link href="/work" className="text-white underline underline-offset-4">Find work</Link> and pass a batch: it is paid within seconds.
              </Empty>
            ) : (
              <div className="rounded-xl border border-white/10 bg-card/60 px-4 py-2">
                <PayoutsTable payouts={payouts} title={(id) => titles.get(id) ?? id} pageSize={PAGE} />
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

const TABS = ["work", "requests", "payouts"] as const;
type Tab = (typeof TABS)[number];
const TAB_NAMES: Record<Tab, string> = { work: "Work you did", requests: "Your requests", payouts: "Payouts" };
const PAGE = 8;

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-white/10 bg-card/60 px-4 py-6 text-sm text-muted-foreground">{children}</p>;
}

/** The list's columns on a laptop: project, standing, batches, earned, last active. */
const WORK_COLS = "xl:grid-cols-[minmax(0,1fr)_9.5rem_9rem_7rem_7rem]";

function WorkTable({ rows }: { rows: WorkRow[] | null }) {
  const paged = usePaged(rows, PAGE);
  if (rows === null) return <Empty>Loading…</Empty>;
  if (rows.length === 0)
    return (
      <Empty>
        None yet.{" "}
        <Link href="/work" className="text-white underline decoration-white/30 underline-offset-4 hover:text-red-300">
          Find a project
        </Link>{" "}
        and pass its qualification test to start.
      </Empty>
    );
  return (
    <>
      <div className="overflow-hidden rounded-xl border border-white/10 bg-card/60" data-dashboard-work>
        <div className={cn("hidden gap-4 border-b border-white/10 px-4 py-2.5 text-xs font-medium text-muted-foreground xl:grid", WORK_COLS)}>
          <span>Project</span>
          <span>Your status</span>
          <span className="text-right">Batches</span>
          <span className="text-right">Earned</span>
          <span className="text-right">Last active</span>
        </div>
        <ul className="divide-y divide-white/10">
          {paged.rows.map((w) => {
            const s = STANDING[w.standing.status];
            const open = w.projectStatus === "active";
            return (
              <li key={w.projectId} className={cn("grid gap-2 px-4 py-3.5 xl:items-center xl:gap-4", WORK_COLS)}>
                <div className="min-w-0">
                  {open ? (
                    <Link href={`/work/${w.projectId}`} className="block truncate text-[15px] font-semibold text-white hover:text-accent">
                      {w.title}
                    </Link>
                  ) : (
                    <span className="block truncate text-[15px] font-semibold text-white/80">{w.title}</span>
                  )}
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {TASK_NAMES[w.taskType]}
                    {open ? "" : " · closed"}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 xl:contents">
                  <div>
                    <StatusBadge tone={s.tone}>{s.text}</StatusBadge>
                  </div>
                  <div className="text-sm tabular text-white xl:text-right">
                    {w.batchesPassed} <span className="text-muted-foreground">passed{w.batchesFailed > 0 ? ` · ${w.batchesFailed} not paid` : ""}</span>
                  </div>
                  <div className="text-sm font-medium tabular text-white xl:text-right">
                    <Amount value={ckb(w.earned, 2)} currency={w.currency ?? "CKB"} />
                  </div>
                  <div className="text-xs text-muted-foreground xl:text-right">{ago(w.lastActiveAt)}</div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <Pager className="mt-3" page={paged.page} pages={paged.pages} onPage={paged.setPage} />
    </>
  );
}

/** The list's columns on a laptop: project, state, funded, paid out, available or refunded. */
const REQUEST_COLS = "xl:grid-cols-[minmax(0,1fr)_9.5rem_6.5rem_6.5rem_6.5rem]";

function RequestTable({ rows, demo }: { rows: RequestRow[] | null; demo: boolean }) {
  const sorted = useMemo(() => (rows ? [...rows].sort((a, b) => b.createdAt - a.createdAt) : null), [rows]);
  const paged = usePaged(sorted, PAGE);
  if (sorted === null) return <Empty>Loading…</Empty>;
  if (sorted.length === 0)
    return (
      <Empty>
        None yet.{" "}
        {!demo && (
          <Link href="/requester/new" className="text-white underline decoration-white/30 underline-offset-4 hover:text-red-300">
            Start a project
          </Link>
        )}{" "}
        to have work labelled.
      </Empty>
    );
  return (
    <>
      <div className="overflow-hidden rounded-xl border border-white/10 bg-card/60" data-dashboard-requests>
        <div className={cn("hidden gap-4 border-b border-white/10 px-4 py-2.5 text-xs font-medium text-muted-foreground xl:grid", REQUEST_COLS)}>
          <span>Project</span>
          <span>State</span>
          <span className="text-right">Funded</span>
          <span className="text-right">Paid out</span>
          <span className="text-right">Left</span>
        </div>
        <ul className="divide-y divide-white/10">
          {paged.rows.map((p) => {
            const st = REQUEST_STATUS[p.status];
            const paidOut = BigInt(p.escrow.rewards) + BigInt(p.escrow.fees);
            const refunded = BigInt(p.escrow.refunded) > 0n;
            const money = (label: string, v: bigint | string) => (
              <div className="xl:text-right">
                <span className="block text-xs text-muted-foreground xl:hidden">{label}</span>
                <span className="text-sm font-medium tabular text-white">
                  <Amount value={ckb(v, 2)} currency={p.currency ?? "CKB"} />
                </span>
              </div>
            );
            return (
              <li key={p.id} className={cn("grid gap-2 px-4 py-3.5 xl:items-center xl:gap-4", REQUEST_COLS)}>
                <div className="min-w-0">
                  <Link href={`/requester/${p.id}`} className="block truncate text-[15px] font-semibold text-white hover:text-accent">
                    {p.title}
                  </Link>
                  <div className="mt-0.5 text-xs text-muted-foreground">{TASK_NAMES[p.taskType]}</div>
                </div>
                <div>
                  <StatusBadge tone={st.tone}>{st.text}</StatusBadge>
                </div>
                <div className="grid grid-cols-3 gap-4 xl:contents">
                  {money("Funded", p.escrow.funded)}
                  {money("Paid out", paidOut)}
                  {money(refunded ? "Refunded" : "Left", refunded ? p.escrow.refunded : p.escrow.available)}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <Pager className="mt-3" page={paged.page} pages={paged.pages} onPage={paged.setPage} />
    </>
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
