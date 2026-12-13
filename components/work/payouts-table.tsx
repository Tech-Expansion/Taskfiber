"use client";

import { useState } from "react";
import { CopyValue, Dot, Pager, usePaged } from "~/components/app/kit";
import { Amount } from "~/components/app/ckb-mark";
import { TRANSFER_TEXT, type TransferRow } from "~/components/work/worker-side";
import { ckb, short } from "~/lib/format";

export const when = (ms: number | null) =>
  ms === null ? "—" : new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * A worker's payouts as a table: when, the project, the amount, the state and the receipt (the Fiber payment hash; the
 * preimage behind a click). The Earnings page and the dashboard's Payouts tab show the same table.
 */
export function PayoutsTable({ payouts, title, pageSize = 10 }: { payouts: TransferRow[]; title: (projectId: string) => string; pageSize?: number }) {
  const paged = usePaged(payouts, pageSize);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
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
                    <Amount value={ckb(t.amount, 2)} currency={t.currency ?? "CKB"} />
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
      <Pager page={paged.page} pages={paged.pages} onPage={paged.setPage} />
    </>
  );
}
