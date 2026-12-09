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
        <Stat label="Paid to your node" value={data ? <CkbAmount value={ckb(data.earnings.paid, 2)} /> : "—"} sub={data ? plural(data.earnings.payouts, "payout") : undefined} />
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

/** Payouts not paid yet: passed batches whose money waits for the worker's node or channel, or is on its way. */
export function waitingPayouts(data: EarningsData | null): { count: number; amount: bigint } {
  const rows = data?.transfers.filter((t) => t.kind === "payout" && t.status !== "paid" && t.status !== "failed") ?? [];
  return { count: rows.length, amount: rows.reduce((s, t) => s + BigInt(t.amount), 0n) };
}

/**
 * Runs the payout channel setup once the worker has qualified, and shows where it is: the six steps while it is being
 * set up, one line once it is open (the steps fold away). It sits right under "Your Fiber node", so starting the node and
 * watching the channel open happen in one place (tester feedback, 2026-12-08).
 *
 * Before the node runs it says what is really waiting: "Your passed batches wait for it" was shown to a worker who had
 * only taken the (unpaid) qualification test, who then looked for a payout that never existed.
 */
export function PayoutSetupPanel({ qualified, earnings }: { qualified: boolean; earnings: EarningsData | null }) {
  const n = useFiberNode();
  const progress = n.setup.worker;
  const running = n.state.phase === "running" && n.registered;
  const waiting = waitingPayouts(earnings);
  useEffect(() => {
    if (qualified && running) void n.ensureSetup("worker");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qualified, running]);
  if (!qualified) {
    return (
      <Panel label="Payout channel">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Pass a qualification test and TaskFiber sends your node a small testnet CKB grant for its channel reserve, then opens a
          payment channel to it. Payouts arrive through that channel. The test itself is not paid.
        </p>
      </Panel>
    );
  }
  if (!running) {
    return (
      <Panel label="Payout channel">
        {waiting.count > 0 ? (
          <Notice tone="warn">
            <CkbAmount value={ckb(waiting.amount, 2)} /> from {plural(waiting.count, "passed batch", "passed batches")} is waiting for you. Start your Fiber node
            above: TaskFiber then opens your payout channel (1–3 minutes the first time) and sends it. Unclaimed payouts are
            voided after 24 hours.
          </Notice>
        ) : (
          <Notice tone="warn">
            Start your Fiber node above: TaskFiber then opens your payout channel to it (1–3 minutes the first time). A batch you
            pass before that waits, and is paid once the channel is open.
          </Notice>
        )}
      </Panel>
    );
  }
  const ready = progress?.step === "ready";
  const at = STEPS.findIndex((s) => s.step === progress?.step);
  const steps = (
    <ol className="space-y-2">
      {STEPS.map((s, i) => (
        <li key={s.step} className="flex items-center gap-3 text-xs">
          <Dot tone={ready || i < at ? "ok" : i === at ? "busy" : "idle"} />
          <span className={i <= at || ready ? "text-foreground" : "text-muted-foreground"}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
  if (ready) {
    return (
      <Panel
        label="Payout channel"
        right={
          <span className="inline-flex items-center gap-2 font-sans text-[11px] font-semibold uppercase tracking-wider text-emerald-300" data-payout-channel="open">
            <Dot tone="ok" /> Open
          </span>
        }
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          {waiting.count > 0 ? (
            <>
              Open. Sending <CkbAmount value={ckb(waiting.amount, 2)} className="text-white" /> to your node now.
            </>
          ) : (
            "Open. Each batch you pass is paid into it within seconds."
          )}
        </p>
        <details className="group mt-3">
          <summary className="-my-2 inline-flex min-h-9 cursor-pointer list-none items-center text-xs text-muted-foreground hover:text-white pointer-coarse:min-h-11">
            <span className="group-open:hidden">Show setup steps</span>
            <span className="hidden group-open:inline">Hide setup steps</span>
          </summary>
          <div className="mt-2">{steps}</div>
        </details>
      </Panel>
    );
  }
  return (
    <Panel label="Payout channel" right={<Spinner />}>
      {steps}
      {progress?.detail && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{progress.detail}</p>}
      {progress?.step === "error" && <Notice tone="error" className="mt-3">{progress.detail}</Notice>}
      {waiting.count > 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          <CkbAmount value={ckb(waiting.amount, 2)} className="text-white" /> from {plural(waiting.count, "passed batch", "passed batches")} is sent as soon as the channel is
          ready.
        </p>
      ) : (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">You can label meanwhile: a batch you pass now is paid once the channel is ready.</p>
      )}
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
  /** The project's real items with their final label, of all (server/services/views.ts). */
  progress: { done: number; total: number };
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
