"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Download } from "lucide-react";
import { AccountGate } from "~/components/app/account-gate";
import { Btn, Help, Panel, usePoll } from "~/components/app/kit";
import { PayoutsTable } from "~/components/work/payouts-table";
import { PageHeader } from "~/components/app/section-nav";
import { Amount } from "~/components/app/ckb-mark";
import { CashOutPanel } from "~/components/node/cashout-panel";
import { type EarningsData, type TransferRow, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { ckb, plural, pct } from "~/lib/format";

export default function EarningsPage() {
  return (
    <AccountGate role="worker">
      <Earnings />
    </AccountGate>
  );
}

/** The payouts as CSV, one row each, for the worker's own records. */
function toCsv(rows: TransferRow[], title: (id: string) => string): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = "paid_at,project,amount,currency,status,payment_hash,preimage";
  const body = rows.map((t) =>
    [t.paidAt ? new Date(t.paidAt).toISOString() : "", title(t.projectId), ckb(t.amount), t.currency ?? "CKB", t.status, t.paymentHash ?? "", t.preimage ?? ""]
      .map(cell)
      .join(","),
  );
  return [head, ...body].join("\n") + "\n";
}

/**
 * Everything a worker was paid, in one place (the earnings used to be spread over the Work page and the
 * dashboard). Like Prolific's balance and Outlier's earnings tab, plus what only TaskFiber has: each payout's Fiber
 * payment hash and preimage, the receipt.
 */
function Earnings() {
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 4_000);
  const projects = usePoll(() => api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects), 30_000);
  const byId = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p])), [projects.data]);
  const title = (id: string) => byId.get(id)?.title ?? id;
  const payouts = useMemo(() => earnings.data?.transfers.filter((t) => t.kind === "payout") ?? null, [earnings.data]);
  const e = earnings.data?.earnings;
  const rusd = e?.byCurrency?.RUSD;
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
        description="Every batch that passes its checks is paid to your Fiber node within seconds, in the project's currency (CKB or RUSD). Workers pay no fee; CKB testnet only."
        actions={
          <Btn tone="outline" size="sm" onClick={download} disabled={!payouts || payouts.length === 0}>
            <Download className="size-4" aria-hidden="true" /> Download CSV
          </Btn>
        }
        className="mb-0"
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          {
            label: "Paid to your node",
            value: e ? <Amount value={ckb(e.paid, 2)} /> : "—",
            sub: rusd ? (
              <>
                and <Amount value={ckb(rusd.paid, 2)} currency="RUSD" />
              </>
            ) : e ? (
              plural(e.payouts, "payout")
            ) : (
              ""
            ),
          },
          {
            label: "On its way",
            value: e ? <Amount value={ckb(e.pending, 2)} /> : "—",
            sub:
              rusd && BigInt(rusd.pending) > 0n ? (
                <>
                  and <Amount value={ckb(rusd.pending, 2)} currency="RUSD" />
                </>
              ) : (
                "sent once your channel is open"
              ),
          },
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
          <PayoutsTable payouts={payouts ?? []} title={title} />
        )}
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
