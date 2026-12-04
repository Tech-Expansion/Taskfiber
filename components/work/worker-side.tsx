"use client";

import { useEffect } from "react";
import { CopyValue, Dot, Eyebrow, Notice, Panel, Spinner, Stat, type DotTone } from "~/components/app/kit";
import { useFiberNode, type SetupStep } from "~/components/node/node-provider";
import { ago, ckb, plural, short } from "~/lib/format";
import { CkbAmount } from "~/components/app/ckb-mark";
import type { Category, TaskType } from "~/server/domain/categories";

export interface TransferRow {
  id: string;
  kind: "payout" | "refund";
  projectId: string;
  batchId: string | null;
  amount: string;
  status: "awaiting_invoice" | "ready" | "sending" | "paid" | "failed";
  paymentHash: string | null;
  preimage: string | null;
  attempts: number;
  lastError: string | null;
  createdAt: number;
  paidAt: number | null;
}

export interface EarningsData {
  earnings: { paid: string; pending: string; payouts: number };
  transfers: TransferRow[];
}

export const TRANSFER_TEXT: Record<TransferRow["status"], { text: string; tone: DotTone }> = {
  awaiting_invoice: { text: "Waiting for your node's invoice", tone: "busy" },
  ready: { text: "Paying", tone: "busy" },
  sending: { text: "In flight", tone: "busy" },
  paid: { text: "Paid", tone: "ok" },
  failed: { text: "Failed", tone: "bad" },
};

export function EarningsPanel({ data }: { data: EarningsData | null }) {
  return (
    <Panel label="Earnings · CKB testnet">
      <div className="grid grid-cols-2 gap-6">
        <Stat label="Paid to your node" value={data ? <CkbAmount value={ckb(data.earnings.paid, 2)} /> : "—"} sub={data ? plural(data.earnings.payouts, "payout") : undefined} accent />
        <Stat label="On its way" value={data ? <CkbAmount value={ckb(data.earnings.pending, 2)} /> : "—"} sub="0% platform fee for workers" />
      </div>
    </Panel>
  );
}

const STEPS: { step: SetupStep; label: string }[] = [
  { step: "grant", label: "Reserve grant requested" },
  { step: "grant-sent", label: "Grant confirming on chain" },
  { step: "channel", label: "TaskFiber opens a channel" },
  { step: "accepting", label: "Your node accepts it" },
  { step: "opening", label: "Channel funding confirms" },
  { step: "ready", label: "Ready for payouts" },
];

/** Runs the payout channel setup once the worker has qualified, and shows where it is. */
export function PayoutSetupPanel({ qualified }: { qualified: boolean }) {
  const n = useFiberNode();
  const progress = n.setup.worker;
  const running = n.state.phase === "running" && n.registered;
  useEffect(() => {
    if (qualified && running) void n.ensureSetup("worker");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qualified, running]);
  if (!qualified) {
    return (
      <Panel label="Payout channel">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Pass a qualification test and TaskFiber sends your node a small testnet CKB grant for its channel reserve, then opens a
          payment channel to it. Payouts arrive through that channel.
        </p>
      </Panel>
    );
  }
  if (!running) {
    return (
      <Panel label="Payout channel">
        <Notice tone="warn">Start your Fiber node to set up the payout channel. Your passed batches wait for it.</Notice>
      </Panel>
    );
  }
  const at = STEPS.findIndex((s) => s.step === progress?.step);
  return (
    <Panel label="Payout channel" right={progress?.step === "ready" ? <span className="font-display text-[10px] uppercase tracking-wider text-emerald-400">Ready</span> : <Spinner />}>
      <ol className="space-y-2">
        {STEPS.map((s, i) => (
          <li key={s.step} className="flex items-center gap-3 text-xs">
            <Dot tone={progress?.step === "ready" || i < at ? "ok" : i === at ? "busy" : "idle"} />
            <span className={i <= at || progress?.step === "ready" ? "text-foreground" : "text-muted-foreground"}>{s.label}</span>
          </li>
        ))}
      </ol>
      {progress?.detail && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{progress.detail}</p>}
      {progress?.step === "error" && <Notice tone="error" className="mt-3">{progress.detail}</Notice>}
    </Panel>
  );
}

export function HistoryPanel({ data, limit = 10 }: { data: EarningsData | null; limit?: number }) {
  const rows = data?.transfers.filter((t) => t.kind === "payout").slice(0, limit) ?? [];
  return (
    <Panel label="Payout history · Fiber payment hashes">
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No payouts yet. Each batch that passes its checks is paid here.</p>
      ) : (
        <ul className="divide-y divide-white/10">
          {rows.map((t) => (
            <li key={t.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 py-2.5">
              <Dot tone={TRANSFER_TEXT[t.status].tone} />
              <div className="min-w-0">
                {t.paymentHash ? <CopyValue value={t.paymentHash} display={short(t.paymentHash, 10, 6)} /> : <span className="text-xs text-muted-foreground">{TRANSFER_TEXT[t.status].text}</span>}
                <div className="text-xs text-muted-foreground">
                  {t.status === "paid" ? `paid ${ago(t.paidAt)}` : t.lastError ? t.lastError : TRANSFER_TEXT[t.status].text}
                </div>
              </div>
              <span className="font-display text-xl tabular">{ckb(t.amount, 2)}</span>
            </li>
          ))}
        </ul>
      )}
      <Eyebrow tone="muted" className="mt-3 block">
        The preimage of each paid hash is your receipt
      </Eyebrow>
    </Panel>
  );
}

export interface WorkerProject {
  id: string;
  title: string;
  taskType: TaskType;
  labelSet: string[];
  instructions: string;
  price: string;
  standing: { status: "none" | "qualifying" | "failed" | "active" | "blocked"; accuracy: number | null; tier: "high" | "medium" | "blocked" | null };
  itemsForYou: number;
  openBatchId: string | null;
  batchSize: number;
  requester: { name: string; fundedProjects: number; paidToWorkers: string; payouts: number };
  details: ProjectDetailsView;
  rules: { qualificationPass: number; qualificationItems: number; minAccuracy: number; batchMinutes: number; suggestions: boolean };
}

/** What the requester tells workers (server/domain/details.ts PublicDetails, as JSON). */
export interface ProjectDetailsView {
  summary: string;
  category: Category | null;
  tags: string[];
  organization: string;
  website: string | null;
  guidelinesUrl: string | null;
  contact: string;
  languages: string[];
  sensitive: boolean;
  visibility: "public" | "unlisted";
  closesAt: number | null;
  maxBatchesPerWorker: number | null;
}

export const STANDING: Record<WorkerProject["standing"]["status"], { text: string; tone: DotTone }> = {
  none: { text: "Qualify to start", tone: "idle" },
  qualifying: { text: "Qualification open", tone: "busy" },
  failed: { text: "Did not qualify", tone: "bad" },
  active: { text: "Qualified", tone: "ok" },
  blocked: { text: "Blocked", tone: "bad" },
};
