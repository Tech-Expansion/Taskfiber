"use client";

import { use, useState } from "react";
import { toast } from "sonner";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { Bar, Btn, CopyValue, Dot, Eyebrow, Input, Notice, Panel, Spinner, Tag, usePoll, type DotTone } from "~/components/app/kit";
import { Crumb, PageHeader, tabListClass, tabTriggerClass, useHashTab } from "~/components/app/section-nav";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { NodePanel } from "~/components/node/node-panel";
import { openNodeMenu } from "~/components/app/node-badge";
import { useFiberNode } from "~/components/node/node-provider";
import { usePlatformChannels } from "~/components/node/node-wallet";
import { Qr } from "~/components/requester/qr";
import { api, errorText } from "~/lib/api";
import { ago, ckb, pct, plural, short } from "~/lib/format";
import { Amount, CkbMark } from "~/components/app/ckb-mark";
import { RUSD_FAUCET_URL } from "~/server/domain/assets";
import { DetailsPanel, type RequesterDetails, type RequesterRules } from "~/components/requester/details-panel";
import { TASK_NAMES, type TaskType } from "~/server/domain/categories";

interface Dashboard {
  project: {
    id: string;
    title: string;
    taskType: TaskType;
    labelSet: string[];
    status: "funding" | "active" | "closing" | "closed";
    /** Per label, in `currency`. */
    price: string;
    /** What the project is priced, funded and paid out in (absent from servers before RUSD: CKB). */
    currency?: Currency;
    instructions: string;
    details: RequesterDetails;
    settings: RequesterRules;
  };
  counts: { items: number; gold: number; open: number; final: number; needsReview: number; released: number; labelsValid: number; labelsPaid: number };
  escrow: { funded: string; reserved: string; rewards: string; fees: string; refunded: string; available: string };
  estimate: { expectedLabels: number; labels: string; goldOverhead: string; rewards: string; fee: string; total: string };
  workers: { qualifying: number; active: number; blocked: number; failed: number };
  batches: { open: number; passed: number; failed: number; expired: number };
  fundings: { id: string; invoice: string; amount: string; expiresAt: number; status: "open" | "paid" | "expired" }[];
  payouts: { paid: number; pending: number };
  model: { agreed: number; compared: number } | null;
}

type Currency = "CKB" | "RUSD";
const currencyOf = (d: Dashboard): Currency => d.project.currency ?? "CKB";

interface ResultRow {
  itemId: string;
  seq: number;
  payload: { prompt?: string; responseA?: string; responseB?: string; image?: string; caption?: string; text?: string };
  state: "final" | "needs_review";
  finalLabel: string | null;
  agreement: string | null;
  confidence: number | null;
  labels?: { worker: string; value: string }[];
}

interface ProjectData {
  dashboard: Dashboard;
  review: ResultRow[];
  events: { id: number; at: number; level: string; kind: string; data: string | null }[];
  refunds: { id: string; amount: string; status: string; paymentHash: string | null; preimage: string | null; lastError: string | null; paidAt: number | null }[];
}

const STATUS: Record<Dashboard["project"]["status"], { text: string; tone: DotTone }> = {
  funding: { text: "Waiting for funding", tone: "warn" },
  active: { text: "Live", tone: "ok" },
  closing: { text: "Closing · refund on its way", tone: "busy" },
  closed: { text: "Closed", tone: "idle" },
};

export default function ProjectDashboardPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  return (
    <AccountGate role="requester">
      <ProjectDashboard projectId={projectId} />
    </AccountGate>
  );
}

function ProjectDashboard({ projectId }: { projectId: string }) {
  const { demo } = useAccount();
  const { data, error, reload } = usePoll(() => api<ProjectData>(`/api/projects/${projectId}`), 3_000, [projectId]);
  const results = usePoll(() => api<{ results: ResultRow[] }>(`/api/projects/${projectId}/results`).then((r) => r.results), 6_000, [projectId]);
  const insights = usePoll(() => api<Insights>(`/api/projects/${projectId}/insights`), 10_000, [projectId]);
  const [tab, setTab] = useHashTab(TABS, "overview");
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data)
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner />
      </div>
    );
  const d = data.dashboard;
  const p = d.project;
  const spent = BigInt(d.escrow.rewards) + BigInt(d.escrow.fees);
  const pace = paceOf(insights.data?.throughput ?? [], d.estimate.expectedLabels, p.status);
  const exportLink = (href: string, label: string) => (
    <a href={href} className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-xs text-white/85 transition-colors hover:border-white/35 hover:text-white">
      {label}
    </a>
  );
  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        crumbs={<Crumb href="/requester">← Projects</Crumb>}
        title={p.title}
        description={
          <>
            {TASK_NAMES[p.taskType]} · <Amount value={ckb(p.price, 4)} currency={currencyOf(d)} /> per label
          </>
        }
        actions={
          <>
            <Tag tone={STATUS[p.status].tone}>{STATUS[p.status].text}</Tag>
            {exportLink(`/api/projects/${projectId}/results?format=csv`, "CSV")}
            {exportLink(`/api/projects/${projectId}/results?download=1`, "JSON")}
          </>
        }
      />

      {p.status === "funding" && (
        // Everything needed to fund, together at the top (one above the other on a phone): the budget and the node that
        // pays it. The node's panel moves to Settings once the project is live.
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <FundingPanel d={d} onChange={reload} />
          {/* A channel that can pay this budget: the budget, plus the reserve the channel keeps (about 100 CKB) and some room. An
              RUSD project's channel is opened by the node itself with its RUSD (FundingPanel), not from "Open channel". */}
          {!demo &&
            (currencyOf(d) === "CKB" ? (
              <NodePanel purpose="requester" suggestShareCkb={Math.ceil(Number(BigInt(d.estimate.total)) / 1e8 + 105)} />
            ) : (
              <NodePanel purpose="requester" currency={currencyOf(d)} />
            ))}
        </div>
      )}

      {/* The figures a requester checks first, on every tab (Labelbox's and Label Studio's project headers). */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Results released" value={`${d.counts.released}/${d.counts.items}`} sub={`${d.counts.needsReview} need your review`}>
          <Bar className="mt-2" tone="neutral" value={d.counts.released} max={d.counts.items} />
        </Kpi>
        <Kpi label="Labels paid" value={d.counts.labelsPaid} sub={`${plural(d.payouts.paid, "payout")} · ${d.payouts.pending} on the way`} />
        <Kpi label="Workers" value={d.workers.active} sub={`qualified · ${d.workers.blocked} blocked`} />
        <Kpi label="Budget spent" value={<Amount value={ckb(spent, 2)} currency={currencyOf(d)} />} sub={`of ${ckb(d.escrow.funded, 2)} · ${ckb(d.escrow.available, 2)} left`}>
          <Bar className="mt-2" value={Number(spent)} max={Number(BigInt(d.escrow.funded) || 1n)} />
        </Kpi>
        <Kpi label="Finishes in" value={pace.eta} sub={pace.note} />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="gap-5">
        <TabsList aria-label="Project" className={tabListClass}>
          {TABS.map((k) => (
            <TabsTrigger
              key={k}
              value={k}
              className={tabTriggerClass}
            >
              {TAB_NAMES[k]}
              {k === "results" && d.counts.needsReview > 0 && <span className="rounded-full bg-amber-400/20 px-1.5 text-[11px] text-amber-100 tabular">{d.counts.needsReview}</span>}
              {k === "workers" && insights.data && <span className="text-xs text-muted-foreground tabular">{insights.data.workers.length}</span>}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-6">
            <Panel label="Pipeline">
              <Pipeline counts={d.counts} />
            </Panel>
            <Panel label="Labels paid over time" right={<span className="text-xs text-muted-foreground">{pace.rateText}</span>}>
              <PaceChart points={insights.data?.throughput ?? null} />
            </Panel>
          </div>
          <div className="min-w-0 space-y-6">
            <EscrowPanel d={d} />
            {d.model && (
              <Panel label="Your model">
                <p className="text-sm text-muted-foreground" data-model-agreement>
                  {d.model.compared === 0
                    ? "Your model's guesses are compared once results are released."
                    : `Your model agreed on ${d.model.agreed} of ${d.model.compared} released results (${Math.round((d.model.agreed / d.model.compared) * 100)}%).`}
                </p>
              </Panel>
            )}
          </div>
        </TabsContent>

        <TabsContent value="results" className="space-y-6">
          {data.review.length > 0 && !demo && <ReviewPanel rows={data.review} labelSet={p.labelSet} onDone={reload} />}
          <Panel
            label="Released results · paid first, released after"
            right={
              <span className="flex flex-wrap gap-2">
                {exportLink(`/api/projects/${projectId}/results?format=csv`, "CSV")}
                {exportLink(`/api/projects/${projectId}/results?download=1`, "JSON")}
                {exportLink(`/api/projects/${projectId}/results?download=1&full=1`, "Full JSON")}
              </span>
            }
          >
            <ResultsTable rows={results.data} />
          </Panel>
        </TabsContent>

        <TabsContent value="workers">
          <Panel label="Workers on this project" right={<span className="text-xs text-muted-foreground">codes are per project; no account is shown</span>}>
            <WorkersTable rows={insights.data?.workers ?? null} currency={currencyOf(d)} />
          </Panel>
        </TabsContent>

        <TabsContent value="activity">
          <Panel label="Activity">
            <ul className="space-y-1.5 font-mono text-[12px]">
              {data.events.map((e) => (
                <li key={e.id} className="flex items-baseline gap-3">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-muted-foreground sm:w-[5.5rem]">{ago(e.at)}</span>
                  <span className="translate-y-[-1px] self-center">
                    <Dot tone={e.level === "error" ? "bad" : e.level === "warn" ? "warn" : e.kind.endsWith(".paid") ? "ok" : "idle"} />
                  </span>
                  {/* Wraps rather than cuts: on a phone a line is longer than the panel. */}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{describe(e, currencyOf(d))}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </TabsContent>

        <TabsContent value="settings" className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          <DetailsPanel projectId={d.project.id} details={d.project.details} settings={d.project.settings} />
          <div className="min-w-0 space-y-6">
            {demo ? (
              <Panel label="Shared demo">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Every visitor opens this same demo requester, so it is read-only: its projects keep running for the next visitor. Its budget was paid over Fiber
                  from TaskFiber&apos;s demo node. To fund, top up and close a project of your own from a Fiber node in your browser, exit (top right) and start
                  as a requester.
                </p>
              </Panel>
            ) : (
              <>
                {p.status === "active" && <TopUpPanel projectId={projectId} currency={currencyOf(d)} onChange={reload} />}
                <ClosePanel d={d} refunds={data.refunds} onChange={reload} />
              </>
            )}
            <EscrowPanel d={d} />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

const TABS = ["overview", "results", "workers", "activity", "settings"] as const;
type TabKey = (typeof TABS)[number];
const TAB_NAMES: Record<TabKey, string> = { overview: "Overview", results: "Results", workers: "Workers", activity: "Activity", settings: "Settings" };

interface Insights {
  workers: {
    code: string;
    status: "qualifying" | "failed" | "active" | "blocked";
    tier: "high" | "medium" | "blocked" | null;
    accuracy: number | null;
    qualification: { correct: number | null; total: number };
    batches: { passed: number; failed: number; open: number };
    labels: number;
    paid: string;
    lastActiveAt: number;
  }[];
  throughput: { at: number; labels: number }[];
}

const HOUR = 3_600_000;

/**
 * The pace of the project and when it should finish, from its paid batches (real items only): the labels of the last
 * 24 hours, or since the first payout when that is shorter, against the labels still expected (Toloka's and Labelbox's
 * "approximate completion time").
 */
function paceOf(points: Insights["throughput"], expected: number, status: Dashboard["project"]["status"]): { eta: string; note: string; rateText: string } {
  const done = points.reduce((s, x) => s + x.labels, 0);
  const left = Math.max(0, expected - done);
  if (status === "closed" || status === "closing") return { eta: "Closed", note: `${done} labels paid`, rateText: "" };
  if (left === 0 && done > 0) return { eta: "Done", note: "every expected label is paid", rateText: "" };
  if (points.length === 0) return { eta: "—", note: "after the first paid batch", rateText: "no paid batch yet" };
  const now = Date.now();
  const since = Math.max(points[0]!.at, now - 24 * HOUR);
  const recent = points.filter((x) => x.at >= since).reduce((s, x) => s + x.labels, 0);
  const hours = Math.max((now - since) / HOUR, 0.25);
  const rate = recent / hours;
  if (rate <= 0) return { eta: "—", note: `${left} labels left · idle 24 h`, rateText: "no paid batch in the last 24 h" };
  const h = left / rate;
  const eta = h < 1 ? `~${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `~${Math.round(h)} h` : `~${Math.round(h / 24)} days`;
  return { eta, note: `${left} labels left at this pace`, rateText: `${rate < 10 ? rate.toFixed(1) : Math.round(rate)} labels an hour` };
}

function Kpi({ label, value, sub, children }: { label: string; value: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-card/60 px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 truncate text-2xl font-semibold tabular text-white">{value}</div>
      {sub && (
        <div className="mt-0.5 truncate text-xs text-muted-foreground" title={typeof sub === "string" ? sub : undefined}>
          {sub}
        </div>
      )}
      {children}
    </div>
  );
}

/** Where the project's real items are: released (paid and visible), still being labelled, and how many need a decision. */
function Pipeline({ counts }: { counts: Dashboard["counts"] }) {
  const left = Math.max(0, counts.items - counts.released);
  const w = (n: number) => `${counts.items ? (n / counts.items) * 100 : 0}%`;
  return (
    <div className="space-y-3">
      <div className="flex h-3 overflow-hidden rounded-full bg-white/10" role="img" aria-label={`${counts.released} of ${counts.items} items released`}>
        <span className="h-full bg-emerald-400/80" style={{ width: w(counts.released) }} />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {(
          [
            ["Released", counts.released, "ok"],
            ["Still being labelled", left, "idle"],
            ["Need your review", counts.needsReview, counts.needsReview > 0 ? "warn" : "idle"],
            ["Check items", counts.gold, "idle"],
          ] as const
        ).map(([k, v, tone]) => (
          <div key={k} className="min-w-0">
            <dt className="flex items-center gap-2 text-xs text-muted-foreground">
              <Dot tone={tone} /> {k}
            </dt>
            <dd className="mt-0.5 text-lg font-semibold tabular text-white">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Labels paid per hour (a short project) or per day, as bars; drawn with HTML so it never overflows a phone. */
function PaceChart({ points }: { points: Insights["throughput"] | null }) {
  if (!points) return <Spinner />;
  if (points.length === 0) return <p className="text-sm text-muted-foreground">No paid batch yet. Each batch that passes its checks shows here when it is paid.</p>;
  const span = points[points.length - 1]!.at - points[0]!.at;
  const size = span < 2 * 24 * HOUR ? HOUR : 24 * HOUR;
  const first = Math.floor(points[0]!.at / size) * size;
  const count = Math.min(24, Math.floor((points[points.length - 1]!.at - first) / size) + 1);
  const start = first + Math.max(0, Math.floor((points[points.length - 1]!.at - first) / size) + 1 - count) * size;
  const buckets = Array.from({ length: count }, (_, i) => ({ at: start + i * size, labels: 0 }));
  for (const x of points) {
    const i = Math.floor((x.at - start) / size);
    if (i >= 0 && i < count) buckets[i]!.labels += x.labels;
  }
  const max = Math.max(...buckets.map((b) => b.labels), 1);
  const fmt = (at: number) => new Date(at).toLocaleString(undefined, size === HOUR ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric" });
  return (
    <div>
      <div className="flex h-36 items-end gap-1.5" role="img" aria-label={`Labels paid per ${size === HOUR ? "hour" : "day"}`}>
        {buckets.map((b) => (
          <div key={b.at} className="flex h-full min-w-0 max-w-12 flex-1 flex-col justify-end" title={`${fmt(b.at)}: ${b.labels} labels`}>
            {b.labels > 0 && <span className="mb-1 text-center text-[11px] tabular text-muted-foreground">{b.labels}</span>}
            <span className="block rounded-t bg-[var(--accent)]/80" style={{ height: `${(b.labels / max) * 100}%`, minHeight: b.labels > 0 ? 3 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
        <span>{fmt(buckets[0]!.at)}</span>
        <span>per {size === HOUR ? "hour" : "day"}</span>
        <span>{fmt(buckets[buckets.length - 1]!.at)}</span>
      </div>
    </div>
  );
}

function EscrowPanel({ d }: { d: Dashboard }) {
  return (
    <Panel label="Escrow">
      <div className="space-y-1.5 text-xs">
        {(
          [
            ["Funded", d.escrow.funded],
            ["Worker rewards", d.escrow.rewards],
            ["Platform fee", d.escrow.fees],
            ["Reserved for open batches", d.escrow.reserved],
            ["Refunded", d.escrow.refunded],
            ["Available", d.escrow.available],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="flex justify-between">
            <span className="text-muted-foreground">{k}</span>
            <Amount className="tabular" value={ckb(v, 4)} currency={currencyOf(d)} />
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Custodial: your unspent budget sits in TaskFiber&apos;s channel until it is spent or refunded. Worker pay never does.</p>
    </Panel>
  );
}

function ResultsTable({ rows }: { rows: ResultRow[] | null }) {
  if (!rows?.length) return <p className="text-xs text-muted-foreground">Nothing released yet. A result appears here once every worker behind it has been paid over Fiber.</p>;
  return (
    <div className="max-h-[560px] overflow-auto">
      {/* Fixed columns: the item takes what is left and truncates, so the table never needs to scroll sideways; the
          agreement column is left out on phones. */}
      <table className="w-full table-fixed font-mono text-[12px]">
        <thead className="sticky top-0 bg-card text-left text-muted-foreground">
          <tr>
            <th className="w-10 px-2 py-2">#</th>
            <th className="px-2 py-2">Item</th>
            <th className="w-24 px-2 py-2">Label</th>
            <th className="hidden w-32 px-2 py-2 sm:table-cell">Agreement</th>
            <th className="w-16 px-2 py-2 text-right">Conf.</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 200).map((r) => (
            <tr key={r.itemId} className="border-t border-white/10">
              <td className="px-2 py-1.5 text-muted-foreground">{r.seq + 1}</td>
              <td className="truncate px-2 py-1.5" title={r.payload.prompt ?? r.payload.text ?? r.payload.caption}>
                {r.payload.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.payload.image} alt="" className="h-9 w-auto" />
                ) : (
                  (r.payload.prompt ?? r.payload.text)
                )}
              </td>
              <td className="truncate px-2 py-1.5 text-accent">{r.finalLabel ?? "—"}</td>
              <td className="hidden truncate px-2 py-1.5 sm:table-cell">{r.agreement}</td>
              <td className="px-2 py-1.5 text-right tabular">{r.confidence === null ? "—" : pct(r.confidence)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const WORKER_STATUS: Record<Insights["workers"][number]["status"], { text: string; tone: DotTone }> = {
  active: { text: "Active", tone: "ok" },
  qualifying: { text: "Taking the test", tone: "busy" },
  blocked: { text: "Blocked", tone: "bad" },
  failed: { text: "Did not qualify", tone: "idle" },
};

/** Each worker's standing and pay on this project (Labelbox's Performance tab, Label Studio's members table). */
function WorkersTable({ rows, currency }: { rows: Insights["workers"] | null; currency: Currency }) {
  if (!rows) return <Spinner />;
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No worker has taken the qualification test yet.</p>;
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-white/10 text-left text-xs text-muted-foreground">
            <th className="px-1 py-2 font-medium">Worker</th>
            <th className="px-1 py-2 font-medium">Status</th>
            <th className="px-1 py-2 text-right font-medium">Test</th>
            <th className="px-1 py-2 text-right font-medium">Batches</th>
            <th className="px-1 py-2 text-right font-medium">Labels</th>
            <th className="px-1 py-2 text-right font-medium">Check accuracy</th>
            <th className="px-1 py-2 text-right font-medium">Paid</th>
            <th className="px-1 py-2 text-right font-medium">Last active</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((w) => (
            <tr key={w.code} className="border-b border-white/10 last:border-0">
              <td className="whitespace-nowrap px-1 py-2.5 font-mono text-[13px] text-white">{w.code}</td>
              <td className="whitespace-nowrap px-1 py-2.5">
                <span className="inline-flex items-center gap-2 text-xs">
                  <Dot tone={WORKER_STATUS[w.status].tone} />
                  {WORKER_STATUS[w.status].text}
                  {w.tier && w.tier !== "blocked" && w.status === "active" && <span className="text-muted-foreground">· {w.tier} trust</span>}
                </span>
              </td>
              <td className="whitespace-nowrap px-1 py-2.5 text-right tabular">{w.qualification.correct === null ? "—" : `${w.qualification.correct}/${w.qualification.total}`}</td>
              <td className="whitespace-nowrap px-1 py-2.5 text-right tabular">
                {w.batches.passed}
                <span className="text-muted-foreground"> passed{w.batches.failed ? ` · ${w.batches.failed} failed` : ""}</span>
              </td>
              <td className="whitespace-nowrap px-1 py-2.5 text-right tabular">{w.labels}</td>
              <td className="whitespace-nowrap px-1 py-2.5 text-right tabular">{w.accuracy === null ? "—" : pct(w.accuracy)}</td>
              <td className="whitespace-nowrap px-1 py-2.5 text-right tabular">
                <Amount value={ckb(w.paid, 2)} currency={currency} />
              </td>
              <td className="whitespace-nowrap px-1 py-2.5 text-right text-muted-foreground">{ago(w.lastActiveAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function describe(e: { kind: string; data: string | null }, currency: Currency): string {
  const d = e.data ? (JSON.parse(e.data) as Record<string, unknown>) : {};
  switch (e.kind) {
    case "funding.paid":
      return `Funded ${ckb(String(d.amount ?? 0), 4)} ${currency} over Fiber`;
    case "batch.issued":
      return `Batch issued (${d.real} items + ${d.gold} hidden checks)`;
    case "batch.passed":
      return `Batch passed · accuracy ${pct(Number(d.accuracy))}`;
    case "batch.failed":
      return `Batch not paid: ${d.failure === "low_accuracy" ? "accuracy below 80%" : "a hidden check was wrong"}`;
    case "payout.paid":
      return `Worker paid ${ckb(String(d.amount ?? 0), 4)} ${currency} · ${short(String(d.paymentHash ?? ""), 6, 4)}`;
    case "worker.blocked":
      return `A worker was blocked (accuracy ${pct(Number(d.accuracy))})`;
    case "worker.audit_miss":
      return "An audit disagreed with a high-trust label";
    case "refund.paid":
      return `Refunded ${ckb(String(d.amount ?? 0), 4)} ${currency} over Fiber`;
    case "item.needs_review":
      return "An item needs your review (three different labels)";
    default:
      return e.kind.replace(/[._]/g, " ");
  }
}

/**
 * Funding: from the requester's browser node (over its channels with TaskFiber when they can pay the budget, else after
 * a grant and a channel sized to it), or from any other Fiber node by invoice. The node's own panel sits beside this one.
 */
function FundingPanel({ d, onChange }: { d: Dashboard; onChange: () => void }) {
  const n = useFiberNode();
  const [invoice, setInvoice] = useState<{ invoice: string; amount: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const setup = n.setup[`requester:${d.project.id}`];
  const currency = currencyOf(d);
  const { canPay } = usePlatformChannels(currency);
  const covered = canPay >= BigInt(d.estimate.total);

  const getInvoice = async () => {
    const r = await api<{ funding: { invoice: string; amount: string } }>(`/api/projects/${d.project.id}/funding`, { body: {} });
    setInvoice(r.funding);
    return r.funding;
  };

  const fundWithNode = async () => {
    setBusy(true);
    try {
      const ready = await n.ensureSetup("requester", d.project.id);
      if (!ready) return;
      const f = await getInvoice();
      const r = await n.pay(f.invoice);
      if (r.ok) {
        toast.success("Funded over Fiber.");
        onChange();
      } else toast.error(`Payment failed: ${r.error}`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label="Fund the project">
      <div className="space-y-4" data-funding-panel>
        <div className="font-display text-4xl text-white tabular">
          <Amount value={ckb(d.estimate.total, 4)} currency={currency} />
        </div>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div>
            {d.counts.items} items × {1.4} labels (estimate) × <Amount value={ckb(d.project.price, 4)} currency={currency} /> ={" "}
            <Amount value={ckb(d.estimate.labels, 4)} currency={currency} />
          </div>
          <div>+ gold overhead {ckb(d.estimate.goldOverhead, 4)} + platform fee 12% {ckb(d.estimate.fee, 4)}</div>
          <div>Unspent budget is refunded over Fiber when you close the project.</div>
        </div>
        {n.state.phase !== "running" ? (
          <Notice tone="info">
            Your Fiber node pays the budget. Start it in <strong className="text-white">Your Fiber node</strong> (beside this panel, or below
            it on a phone), then come back to this button.
          </Notice>
        ) : (
          <div className="space-y-3">
            <Btn tone="primary" size="lg" onClick={() => void fundWithNode()} disabled={busy} chevron>
              {busy ? "Funding" : "Fund from my Fiber node"}
            </Btn>
            <p className="text-xs leading-relaxed text-muted-foreground" data-funding-route={covered ? "channel" : "setup"}>
              {covered ? (
                <>
                  Your {currency} channels with TaskFiber can pay <Amount value={ckb(canPay, 2)} currency={currency} />: the budget goes over them at once.
                </>
              ) : currency === "RUSD" ? (
                <>
                  Your node opens an RUSD channel to TaskFiber with the budget, then pays from it. It needs the RUSD on chain (from the{" "}
                  <a href={RUSD_FAUCET_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    Stable++ faucet
                  </a>
                  , to the address in Your Fiber node), and TaskFiber sends it about 250 testnet CKB for the channel.
                </>
              ) : (
                <>
                  Your channels with TaskFiber can pay <Amount value={ckb(canPay, 2)} />, less than the budget. TaskFiber first sends your
                  node testnet CKB and opens a channel sized to it (about a minute), then your node pays. Or open a channel from your
                  node&apos;s own CKB in Your Fiber node.
                </>
              )}
            </p>
          </div>
        )}
        {setup && setup.step === "need-funds" && <Notice tone="warn">{setup.detail}</Notice>}
        {setup && setup.step !== "ready" && setup.step !== "error" && setup.step !== "need-funds" && (
          <p className="text-xs text-muted-foreground">
            <Spinner className="mr-2 align-middle" />
            {setup.detail ?? setup.step}
          </p>
        )}
        {setup?.step === "error" && <Notice tone="error">{setup.detail}</Notice>}
        <details className="group border-t border-white/10 pt-3">
          <summary className="-my-3 flex min-h-11 cursor-pointer items-center text-xs text-muted-foreground hover:text-red-300">Pay from another Fiber node instead</summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Any Fiber node with a route to TaskFiber&apos;s node can pay this invoice. It is valid for one hour; the project goes live
              once it is paid.
            </p>
            {invoice ? (
              <div className="space-y-3">
                <Qr value={invoice.invoice} size={180} />
                <CopyValue value={invoice.invoice} display={short(invoice.invoice, 18, 10)} />
              </div>
            ) : (
              <Btn size="sm" onClick={() => void getInvoice().catch((e) => toast.error(errorText(e)))}>
                Show invoice
              </Btn>
            )}
          </div>
        </details>
      </div>
    </Panel>
  );
}

/**
 * Top-up: a platform invoice for the amount. Paid from the browser node: over its channel when that still has room,
 * otherwise after a channel sized to the top-up (grant, then the platform's channel, ref "topup:<fundingId>").
 * Or from any other Fiber node, with the invoice shown.
 */
function TopUpPanel({ projectId, currency, onChange }: { projectId: string; currency: Currency; onChange: () => void }) {
  const n = useFiberNode();
  const [amount, setAmount] = useState("10");
  const [funding, setFunding] = useState<{ id: string; invoice: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const progress = funding ? n.setup[`requester:topup:${funding.id}`] : undefined;
  const topUp = async () => {
    setBusy(true);
    try {
      const r = await api<{ funding: { id: string; invoice: string } }>(`/api/projects/${projectId}/funding`, { body: { amount } });
      setFunding(r.funding);
      if (n.state.phase !== "running") return;
      let paid = await n.pay(r.funding.invoice);
      if (!paid.ok) {
        // The channel from the first funding is spent: set up one sized to this top-up, then pay again.
        const ready = await n.ensureSetup("requester", `topup:${r.funding.id}`);
        paid = ready ? await n.pay(r.funding.invoice) : { ok: false, error: "the channel for the top-up is not ready" };
      }
      if (paid.ok) {
        toast.success(`Topped up ${amount} ${currency} over Fiber.`);
        setFunding(null);
        onChange();
      } else toast.error(`Payment failed: ${paid.error}. You can pay the invoice from another Fiber node.`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel label="Top up">
      <div className="flex gap-2">
        <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        <Btn onClick={() => void topUp()} disabled={busy}>
          {busy ? "Working" : currency === "CKB" ? <>Add <CkbMark /></> : <>Add {currency}</>}
        </Btn>
      </div>
      {progress && progress.step !== "ready" && (
        <p className="mt-3 text-xs text-muted-foreground">
          <Spinner className="mr-2 align-middle" />
          {progress.detail ?? progress.step}
        </p>
      )}
      {funding && (
        <div className="mt-3 space-y-1">
          <Eyebrow tone="muted">Invoice (any Fiber node)</Eyebrow>
          <CopyValue value={funding.invoice} display={short(funding.invoice, 14, 8)} />
        </div>
      )}
    </Panel>
  );
}

function ClosePanel({ d, refunds, onChange }: { d: Dashboard; refunds: ProjectData["refunds"]; onChange: () => void }) {
  const n = useFiberNode();
  const [busy, setBusy] = useState(false);
  const close = async () => {
    if (!confirm("Close the project? No new batches will be issued. Labels still waiting for another worker are delivered as they are, and the unspent budget is refunded to your Fiber node.")) return;
    setBusy(true);
    try {
      await api(`/api/projects/${d.project.id}/close`, { method: "POST" });
      onChange();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (d.project.status === "funding") return null;
  return (
    <Panel label="Close & refund">
      {d.project.status === "active" ? (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Stops new batches. Once open batches finish, the <Amount value={ckb(d.escrow.available, 4)} currency={currencyOf(d)} /> not spent goes back to your Fiber
            node.
          </p>
          <Btn tone="danger" onClick={() => void close()} disabled={busy}>
            Close project
          </Btn>
        </div>
      ) : (
        <div className="space-y-3">
          {refunds.length === 0 && <p className="text-xs text-muted-foreground">Waiting for open batches to finish.</p>}
          {refunds.map((r) => (
            <div key={r.id} className="space-y-1">
              <div className="flex items-center gap-2 text-xs">
                <Dot tone={r.status === "paid" ? "ok" : "busy"} />
                Refund <Amount value={ckb(r.amount, 4)} currency={currencyOf(d)} /> · {r.status === "paid" ? "paid" : r.status === "awaiting_invoice" ? "waiting for your node's invoice" : r.status}
              </div>
              {r.paymentHash && <CopyValue value={r.paymentHash} display={short(r.paymentHash, 10, 6)} />}
              {r.status !== "paid" && n.state.phase !== "running" && (
                <Notice tone="warn">
                  Start your Fiber node: the refund is paid to it.{" "}
                  <button type="button" onClick={openNodeMenu} className="ml-1 inline-flex min-h-8 items-center rounded-full border border-current/40 px-3 text-xs font-medium hover:bg-white/10">
                    Open your node
                  </button>
                </Notice>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function ReviewPanel({ rows, labelSet, onDone }: { rows: ResultRow[]; labelSet: string[]; onDone: () => void }) {
  const decide = async (itemId: string, label: string) => {
    try {
      await api(`/api/items/${itemId}/review`, { body: { label } });
      onDone();
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  return (
    <Panel label={`Needs your review · ${rows.length}`}>
      <div className="space-y-5">
        {rows.map((r) => (
          <div key={r.itemId} className="space-y-2 border-b border-white/10 pb-4">
            <div className="text-sm">
              {r.payload.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.payload.image} alt="" className="h-32 w-auto" />
              ) : (
                r.payload.prompt
              )}
            </div>
            <div className="text-xs text-muted-foreground">Workers said: {r.labels?.map((l) => `${l.worker} → ${l.value}`).join(" · ")}</div>
            <div className="flex flex-wrap gap-2">
              {labelSet.map((l) => (
                <Btn key={l} size="sm" onClick={() => void decide(r.itemId, l)}>
                  {l}
                </Btn>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
