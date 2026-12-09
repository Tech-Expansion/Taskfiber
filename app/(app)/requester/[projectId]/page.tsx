"use client";

import Link from "next/link";
import { use, useState } from "react";
import { toast } from "sonner";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { Bar, Btn, CopyValue, Display, Dot, Eyebrow, Input, Notice, Panel, Spinner, Stat, Tag, stickyAside, usePoll, type DotTone } from "~/components/app/kit";
import { NodePanel } from "~/components/node/node-panel";
import { cn } from "~/lib/utils";
import { useFiberNode } from "~/components/node/node-provider";
import { usePlatformChannels } from "~/components/node/node-wallet";
import { Qr } from "~/components/requester/qr";
import { api, errorText } from "~/lib/api";
import { ago, ckb, pct, plural, short } from "~/lib/format";
import { CkbAmount, CkbMark } from "~/components/app/ckb-mark";
import { DetailsPanel, type RequesterDetails, type RequesterRules } from "~/components/requester/details-panel";
import { TASK_NAMES, type TaskType } from "~/server/domain/categories";

interface Dashboard {
  project: {
    id: string;
    title: string;
    taskType: TaskType;
    labelSet: string[];
    status: "funding" | "active" | "closing" | "closed";
    price: string;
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
  return (
    <div className="space-y-8">
      <div>
        <Link href="/requester" className="-my-3 inline-flex min-h-11 items-center font-sans font-semibold text-[10px] uppercase tracking-wider text-muted-foreground hover:text-accent">
          ← Projects
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <Eyebrow>{TASK_NAMES[p.taskType]} · <CkbAmount value={ckb(p.price, 4)} /> per label</Eyebrow>
            <Display className="mt-2 text-4xl md:text-5xl">{p.title}</Display>
          </div>
          <Tag tone={STATUS[p.status].tone}>{STATUS[p.status].text}</Tag>
        </div>
      </div>

      {p.status === "funding" && (
        // Everything needed to fund, together at the top (one above the other on a phone): the budget and the node that
        // pays it. The node's panel moves back to the side once the project is live.
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <FundingPanel d={d} onChange={reload} />
          {/* A channel that can pay this budget: the budget, plus the reserve the channel keeps (about 100 CKB) and some room. */}
          {!demo &&<NodePanel purpose="requester" suggestShareCkb={Math.ceil(Number(BigInt(d.estimate.total)) / 1e8 + 105)} />}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        <Panel label="Results released">
          <Stat label="Paid & verified" value={`${d.counts.released}/${d.counts.items}`} sub={`${d.counts.final} final · ${d.counts.needsReview} need review`} />
          <Bar className="mt-4" tone="neutral" value={d.counts.released} max={d.counts.items} />
          {d.model && (
            <p className="mt-3 text-xs text-muted-foreground" data-model-agreement>
              {d.model.compared === 0
                ? "Your model's guesses are compared once results are released."
                : `Your model agreed on ${d.model.agreed} of ${d.model.compared} (${Math.round((d.model.agreed / d.model.compared) * 100)}%).`}
            </p>
          )}
        </Panel>
        <Panel label="Labels">
          <Stat label="Paid to workers" value={d.counts.labelsPaid} sub={`${plural(d.payouts.paid, "payout")} · ${d.payouts.pending} on the way`} />
        </Panel>
        <Panel label="Workers">
          <Stat label="Qualified" value={d.workers.active} sub={`${d.workers.blocked} blocked · ${d.workers.failed} failed test`} />
        </Panel>
        <Panel label={<span className="inline-flex items-center gap-2">Budget <CkbMark /></span>}>
          <Stat label="Spent / funded" value={<CkbAmount value={ckb(spent, 2)} />} sub={`of ${ckb(d.escrow.funded, 2)} · ${ckb(d.escrow.available, 2)} available · ${ckb(d.escrow.reserved, 2)} reserved`} />
          <Bar className="mt-4" value={Number(spent)} max={Number(BigInt(d.escrow.funded) || 1n)} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Panel
            label="Released results · paid first, released after"
            right={
              <span className="-my-3 flex font-sans font-semibold text-[10px] uppercase tracking-wider">
                <a className="inline-flex min-h-11 min-w-11 items-center justify-center px-1.5 hover:text-accent" href={`/api/projects/${projectId}/results?format=csv`}>CSV</a>
                <a className="inline-flex min-h-11 min-w-11 items-center justify-center px-1.5 hover:text-accent" href={`/api/projects/${projectId}/results?download=1`}>JSON</a>
                <a className="inline-flex min-h-11 min-w-11 items-center justify-center px-1.5 hover:text-accent" href={`/api/projects/${projectId}/results?download=1&full=1`}>Full JSON</a>
              </span>
            }
          >
            {!results.data?.length ? (
              <p className="text-xs text-muted-foreground">Nothing released yet. A result appears here once every worker behind it has been paid over Fiber.</p>
            ) : (
              <div className="max-h-[480px] overflow-auto">
                {/* Fixed columns: the item takes what is left and truncates, so the table never needs to scroll sideways; the
                    agreement column is left out on phones. */}
                <table className="w-full table-fixed font-mono text-[11px]">
                  <thead className="sticky top-0 bg-card text-left text-muted-foreground">
                    <tr>
                      <th className="w-9 px-2 py-2">#</th>
                      <th className="px-2 py-2">Item</th>
                      <th className="w-24 px-2 py-2">Label</th>
                      <th className="hidden w-28 px-2 py-2 sm:table-cell">Agreement</th>
                      <th className="w-14 px-2 py-2 text-right">Conf.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.data.slice(0, 200).map((r) => (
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
            )}
          </Panel>
          {data.review.length > 0 && !demo && <ReviewPanel rows={data.review} labelSet={p.labelSet} onDone={reload} />}
          <Panel label="Activity">
            <ul className="max-h-80 space-y-1.5 overflow-auto font-mono text-[11px]">
              {data.events.map((e) => (
                <li key={e.id} className="flex items-baseline gap-3">
                  <span className="w-[4.5rem] shrink-0 whitespace-nowrap text-muted-foreground sm:w-[5.5rem]">{ago(e.at)}</span>
                  <span className="translate-y-[-1px] self-center">
                    <Dot tone={e.level === "error" ? "bad" : e.level === "warn" ? "warn" : e.kind.endsWith(".paid") ? "ok" : "idle"} />
                  </span>
                  {/* Wraps rather than cuts: on a phone a line is longer than the panel. */}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{describe(e)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        <aside className={cn("space-y-4", stickyAside)}>
          <DetailsPanel projectId={d.project.id} details={d.project.details} settings={d.project.settings} />
          {demo ? (
            <Panel label="Shared demo">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Every visitor opens this same demo requester, so it is read-only: its projects keep running for the next
                visitor. Its budget was paid over Fiber from TaskFiber&apos;s demo node. To fund, top up and close a
                project of your own from a Fiber node in your browser, exit (top right) and start as a requester.
              </p>
            </Panel>
          ) : (
            <>
              {p.status !== "funding" && <NodePanel purpose="requester" compact />}
              {p.status === "active" && <TopUpPanel projectId={projectId} onChange={reload} />}
              <ClosePanel d={d} refunds={data.refunds} onChange={reload} />
            </>
          )}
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
                  <CkbAmount className="tabular" value={ckb(v, 4)} />
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Custodial: your unspent budget sits in TaskFiber's channel until it is spent or refunded. Worker pay never does.
            </p>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function describe(e: { kind: string; data: string | null }): string {
  const d = e.data ? (JSON.parse(e.data) as Record<string, unknown>) : {};
  switch (e.kind) {
    case "funding.paid":
      return `Funded ${ckb(String(d.amount ?? 0), 4)} CKB over Fiber`;
    case "batch.issued":
      return `Batch issued (${d.real} items + ${d.gold} hidden checks)`;
    case "batch.passed":
      return `Batch passed · accuracy ${pct(Number(d.accuracy))}`;
    case "batch.failed":
      return `Batch not paid: ${d.failure === "low_accuracy" ? "accuracy below 80%" : "a hidden check was wrong"}`;
    case "payout.paid":
      return `Worker paid ${ckb(String(d.amount ?? 0), 4)} CKB · ${short(String(d.paymentHash ?? ""), 6, 4)}`;
    case "worker.blocked":
      return `A worker was blocked (accuracy ${pct(Number(d.accuracy))})`;
    case "worker.audit_miss":
      return "An audit disagreed with a high-trust label";
    case "refund.paid":
      return `Refunded ${ckb(String(d.amount ?? 0), 4)} CKB over Fiber`;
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
  const { canPay } = usePlatformChannels();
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
          <CkbAmount value={ckb(d.estimate.total, 4)} />
        </div>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div>{d.counts.items} items × {1.4} labels (estimate) × <CkbAmount value={ckb(d.project.price, 4)} /> = <CkbAmount value={ckb(d.estimate.labels, 4)} /></div>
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
                <>Your channels with TaskFiber can pay <CkbAmount value={ckb(canPay, 2)} />: the budget goes over them at once.</>
              ) : (
                <>
                  Your channels with TaskFiber can pay <CkbAmount value={ckb(canPay, 2)} />, less than the budget. TaskFiber first sends your
                  node testnet CKB and opens a channel sized to it (about a minute), then your node pays. Or open a channel from your
                  node&apos;s own CKB in Your Fiber node.
                </>
              )}
            </p>
          </div>
        )}
        {setup && setup.step !== "ready" && setup.step !== "error" && (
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
function TopUpPanel({ projectId, onChange }: { projectId: string; onChange: () => void }) {
  const n = useFiberNode();
  const [amount, setAmount] = useState("10");
  const [funding, setFunding] = useState<{ id: string; invoice: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const progress = funding ? n.setup[`requester:topup:${funding.id}`] : undefined;
  const topUp = async () => {
    setBusy(true);
    try {
      const r = await api<{ funding: { id: string; invoice: string } }>(`/api/projects/${projectId}/funding`, { body: { amountCkb: amount } });
      setFunding(r.funding);
      if (n.state.phase !== "running") return;
      let paid = await n.pay(r.funding.invoice);
      if (!paid.ok) {
        // The channel from the first funding is spent: set up one sized to this top-up, then pay again.
        const ready = await n.ensureSetup("requester", `topup:${r.funding.id}`);
        paid = ready ? await n.pay(r.funding.invoice) : { ok: false, error: "the channel for the top-up is not ready" };
      }
      if (paid.ok) {
        toast.success(`Topped up ${amount} CKB over Fiber.`);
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
          {busy ? "Working" : <>Add <CkbMark /></>}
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
            Stops new batches. Once open batches finish, the <CkbAmount value={ckb(d.escrow.available, 4)} /> not spent goes back to your Fiber node.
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
                Refund <CkbAmount value={ckb(r.amount, 4)} /> · {r.status === "paid" ? "paid" : r.status === "awaiting_invoice" ? "waiting for your node's invoice" : r.status}
              </div>
              {r.paymentHash && <CopyValue value={r.paymentHash} display={short(r.paymentHash, 10, 6)} />}
              {r.status !== "paid" && n.state.phase !== "running" && <Notice tone="warn">Start your Fiber node: the refund is paid to it.</Notice>}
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
