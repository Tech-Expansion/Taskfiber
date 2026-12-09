"use client";

import Link from "next/link";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { Display, Eyebrow, Panel, Stat, StatusBadge, usePoll, type DotTone } from "~/components/app/kit";
import { CkbAmount } from "~/components/app/ckb-mark";
import { CashOutPanel } from "~/components/node/cashout-panel";
import { NodePanel } from "~/components/node/node-panel";
import { EarningsPanel, HistoryPanel, PayoutSetupPanel, STANDING, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { ago, ckb, plural } from "~/lib/format";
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
 * One account at a glance (tester feedback, 2026-12-08): its Fiber node and channels, what it has earned and what is on
 * its way, the projects it worked on (closed ones too), the projects it requested, its payout history and cash-out.
 * Everything here is also on the Work and Request pages; this puts it in one place.
 */
function Dashboard() {
  const { account } = useAccount();
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 4_000);
  const work = usePoll(() => api<{ work: WorkRow[] }>("/api/me/work").then((r) => r.work), 8_000);
  const requests = usePoll(() => api<{ projects: RequestRow[] }>("/api/projects").then((r) => r.projects), 8_000);
  const qualified = !!work.data?.some((w) => w.standing.status === "active" || w.standing.status === "blocked");
  const requester = (requests.data?.length ?? 0) > 0;
  const spent = (requests.data ?? []).reduce((s, p) => s + BigInt(p.escrow.rewards) + BigInt(p.escrow.fees), 0n);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-8">
        <div className="tf-in">
          <Eyebrow>Dashboard{account ? ` · ${account.name}` : ""}</Eyebrow>
          <Display className="mt-3 text-4xl md:text-6xl">YOUR ACCOUNT</Display>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Your Fiber node and its channels, what you have earned, the projects you worked on and the ones you requested. CKB
            testnet.
          </p>
        </div>

        <section className="glass grid grid-cols-2 gap-6 rounded-2xl p-5 md:grid-cols-4" aria-label="Totals">
          <Stat label="Paid to your node" value={earnings.data ? <CkbAmount value={ckb(earnings.data.earnings.paid, 2)} /> : "—"} sub={earnings.data ? plural(earnings.data.earnings.payouts, "payout") : undefined} />
          <Stat label="On its way" value={earnings.data ? <CkbAmount value={ckb(earnings.data.earnings.pending, 2)} /> : "—"} sub="0% fee for workers" />
          <Stat label="Projects worked on" value={work.data ? work.data.length : "—"} sub={work.data ? plural(work.data.reduce((s, w) => s + w.batchesPassed, 0), "batch passed", "batches passed") : undefined} />
          <Stat label="Projects requested" value={requests.data ? requests.data.length : "—"} sub={requests.data ? <>paid out <CkbAmount value={ckb(spent, 2)} /></> : undefined} />
        </section>

        <Panel label="Work you took part in">
          {work.data === null ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : work.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              None yet. <Link href="/work" className="text-white underline decoration-white/30 underline-offset-4 hover:text-red-300">Pick a project</Link> and pass its qualification test to start.
            </p>
          ) : (
            <ul className="divide-y divide-white/10" data-dashboard-work>
              {work.data.map((w) => {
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
                        <span className="text-xs text-muted-foreground">{TASK_NAMES[w.taskType]}{open ? "" : " · project closed"}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <StatusBadge tone={s.tone}>{s.text}</StatusBadge>
                        <span>{plural(w.batchesPassed, "batch passed", "batches passed")}</span>
                        {w.batchesFailed > 0 && <span>{w.batchesFailed} not paid</span>}
                        <span>active {ago(w.lastActiveAt)}</span>
                      </div>
                    </div>
                    <div className="text-left text-xs text-muted-foreground sm:text-right">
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
        </Panel>

        <Panel label="Your requests">
          {requests.data === null ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : requests.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              None yet. <Link href="/requester" className="text-white underline decoration-white/30 underline-offset-4 hover:text-red-300">Start a project</Link> to have work labelled.
            </p>
          ) : (
            <ul className="divide-y divide-white/10" data-dashboard-requests>
              {requests.data.map((p) => {
                const st = REQUEST_STATUS[p.status];
                const paidOut = BigInt(p.escrow.rewards) + BigInt(p.escrow.fees);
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
                        <div>funded</div>
                      </div>
                      <div>
                        <div className="font-display text-base tabular text-white">{ckb(paidOut, 2)}</div>
                        <div>paid out</div>
                      </div>
                      <div>
                        <div className="font-display text-base tabular text-white">{ckb(BigInt(p.escrow.refunded) > 0n ? p.escrow.refunded : p.escrow.available, 2)}</div>
                        <div>{BigInt(p.escrow.refunded) > 0n ? "refunded" : "available"}</div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <HistoryPanel data={earnings.data} limit={50} />
      </div>

      <aside className="order-first space-y-4 lg:order-none">
        <NodePanel purpose={requester && !qualified ? "requester" : "worker"} />
        {qualified && <PayoutSetupPanel qualified earnings={earnings.data} />}
        <EarningsPanel data={earnings.data} />
        <CashOutPanel />
      </aside>
    </div>
  );
}
