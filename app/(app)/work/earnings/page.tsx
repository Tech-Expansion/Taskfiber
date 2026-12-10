"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { AccountGate } from "~/components/app/account-gate";
import { Btn, CopyValue, Dot, Help, Pager, Panel, usePaged, usePoll } from "~/components/app/kit";
import { PageHeader } from "~/components/app/section-nav";
import { CkbAmount } from "~/components/app/ckb-mark";
import { CashOutPanel } from "~/components/node/cashout-panel";
import { TRANSFER_TEXT, type EarningsData, type TransferRow, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { ckb, plural, pct, short } from "~/lib/format";

export default function EarningsPage() {
  return (
    <AccountGate role="worker">
      <Earnings />
    </AccountGate>
  );
}

const when = (ms: number | null) =>
  ms === null ? "—" : new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** The payouts as CSV, one row each, for the worker's own records. */
function toCsv(rows: TransferRow[], title: (id: string) => string): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = "paid_at,project,amount_ckb,status,payment_hash,preimage";
  const body = rows.map((t) =>
    [t.paidAt ? new Date(t.paidAt).toISOString() : "", title(t.projectId), ckb(t.amount), t.status, t.paymentHash ?? "", t.preimage ?? ""].map(cell).join(","),
  );
  return [head, ...body].join("\n") + "\n";
}

/**
 * Everything a worker was paid, in one place. Like Prolific's balance and Outlier's earnings tab, plus what only TaskFiber has: each payout's Fiber
 * payment hash and preimage, the receipt.
 */
function Earnings() {
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 4_000);
  const projects = usePoll(() => api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects), 30_000);
  const byId = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p])), [projects.data]);
  const title = (id: string) => byId.get(id)?.title ?? id;
  const payouts = useMemo(() => earnings.data?.transfers.filter((t) => t.kind === "payout") ?? null, [earnings.data]);
  const paged = usePaged(payouts, 10);
  const [open, setOpen] = useState<string | null>(null);
  const e = earnings.data?.earnings;
  const mine = (projects.data ?? []).filter((p) => p.standing.status !== "none");

  const download = () => {
    if (!payouts) return;
    const url = URL.createObjectURL(new Blob([toCsv(payouts, title)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "taskfiber-payouts.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="tf-in space-y-6">
      <PageHeader
        title="Earnings"
        description="Every batch that passes its checks is paid to your Fiber node within seconds. Workers pay no fee; CKB testnet only."
        actions={
          <Btn tone="outline" size="sm" onClick={download} disabled={!payouts || payouts.length === 0}>
            <Download className="size-4" aria-hidden="true" /> Download CSV
          </Btn>
        }
        className="mb-0"
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Paid to your node", value: e ? <CkbAmount value={ckb(e.paid, 2)} /> : "—", sub: e ? plural(e.payouts, "payout") : "" },
          { label: "On its way", value: e ? <CkbAmount value={ckb(e.pending, 2)} /> : "—", sub: "sent once your channel is open" },
          { label: "Projects", value: projects.data ? mine.length : "—", sub: "tests taken or work done" },
          {
            label: "Best accuracy",
            value: mine.some((p) => p.standing.accuracy !== null) ? pct(Math.max(...mine.map((p) => p.standing.accuracy ?? 0))) : "—",
            sub: "on hidden check items",
          },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-white/10 bg-card/60 px-4 py-3">
            <div className="text-xs text-muted-foreground">{k.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular text-white">{k.value}</div>
            {k.sub && <div className="mt-0.5 text-xs text-muted-foreground">{k.sub}</div>}
          </div>
        ))}
      </div>

      <Panel
        label={
          <span className="inline-flex items-center gap-1.5">
            Payouts
            <Help align="left">Each payout is a Fiber payment. Its payment hash is public; its preimage, shown once the batch is paid, is your receipt.</Help>
          </span>
        }
        right={payouts && payouts.length > 0 ? <span className="text-xs text-muted-foreground tabular">{plural(payouts.length, "payout")}</span> : undefined}
      >
        {payouts && payouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No payouts yet. <Link href="/work" className="text-white underline underline-offset-4">Find work</Link> and pass a batch: it is paid here within seconds.
          </p>
        ) : (
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-white/10 text-left text-xs text-muted-foreground">
                  <th className="px-1 py-2 font-medium">Paid</th>
                  <th className="px-1 py-2 font-medium">Project</th>
                  <th className="px-1 py-2 text-right font-medium">Amount</th>
                  <th className="px-1 py-2 font-medium">Status</th>
                  <th className="px-1 py-2 font-medium">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {paged.rows.map((t) => (
                  <tr key={t.id} className="border-b border-white/10 align-top last:border-0">
                    <td className="whitespace-nowrap px-1 py-2.5 text-muted-foreground">{when(t.paidAt ?? t.createdAt)}</td>
                    <td className="max-w-56 truncate px-1 py-2.5 text-white">{title(t.projectId)}</td>
                    <td className="whitespace-nowrap px-1 py-2.5 text-right font-medium tabular text-white">
                      <CkbAmount value={ckb(t.amount, 2)} />
                    </td>
                    <td className="whitespace-nowrap px-1 py-2.5">
                      <span className="inline-flex items-center gap-2 text-xs">
                        <Dot tone={TRANSFER_TEXT[t.status].tone} />
                        {TRANSFER_TEXT[t.status].text}
                      </span>
                    </td>
                    <td className="px-1 py-2.5">
                      {t.paymentHash ? (
                        <div className="space-y-1">
                          <CopyValue value={t.paymentHash} display={short(t.paymentHash, 8, 6)} />
                          {t.preimage && (
                            <button type="button" className="block text-xs text-muted-foreground underline underline-offset-4 hover:text-white" onClick={() => setOpen(open === t.id ? null : t.id)}>
                              {open === t.id ? "Hide preimage" : "Show preimage"}
                            </button>
                          )}
                          {open === t.id && t.preimage && <CopyValue value={t.preimage} display={short(t.preimage, 8, 6)} />}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">{t.lastError ?? "—"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={paged.page} pages={paged.pages} onPage={paged.setPage} />
      </Panel>

      <Panel label="Qualifications">
        {mine.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tests taken yet. Each project has its own 10-item test; pass it to get paid batches.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {mine.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                <Link href={`/work/${p.id}`} className="min-w-0 truncate text-white hover:text-accent">
                  {p.title}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {p.standing.status === "active" ? "Qualified" : p.standing.status === "blocked" ? "Blocked" : p.standing.status === "failed" ? "Did not qualify" : "Test open"}
                  {p.standing.accuracy !== null ? ` · ${pct(p.standing.accuracy)} accuracy` : ""}
                  {p.standing.tier && p.standing.tier !== "blocked" ? ` · ${p.standing.tier} trust` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <CashOutPanel />
    </div>
  );
}
