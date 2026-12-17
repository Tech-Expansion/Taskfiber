"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Btn, CopyValue, Dot, Notice, Panel } from "~/components/app/kit";
import { Amount } from "~/components/app/ckb-mark";
import { openNodeMenu } from "~/components/app/node-badge";
import { useFiberNode } from "~/components/node/node-provider";
import { currencyOf, type Dashboard, type ProjectData } from "~/components/requester/project-dashboard";
import { api, errorText } from "~/lib/api";
import { ckb, short } from "~/lib/format";

export function ClosePanel({ d, refunds, onChange }: { d: Dashboard; refunds: ProjectData["refunds"]; onChange: () => void }) {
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
