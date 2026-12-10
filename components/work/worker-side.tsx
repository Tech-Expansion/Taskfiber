"use client";

import { useEffect, type ReactNode } from "react";
import { Block, CopyValue, Dot, Help, Notice, Pager, Panel, Spinner, Stat, usePaged, type DotTone } from "~/components/app/kit";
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
 * Starts the payout channel setup once the worker has qualified and the node runs. Mounted by the Work pages and the
 * dashboard (WorkShell, Dashboard), so the channel opens whether or not the header's node menu is open (it used to live
 * in PayoutSetupPanel, which moved into that menu on 2026-12-10).
 */
export function useAutoPayoutSetup(qualified: boolean): void {
  const n = useFiberNode();
  const running = n.state.phase === "running" && n.registered;
  useEffect(() => {
    if (qualified && running) void n.ensureSetup("worker");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qualified, running]);
}

/**
 * Shows where the payout channel setup is: the six steps while it is being set up, one line once it is open (the steps
 * fold away). It sits right under "Your Fiber node", so starting the node and watching the channel open happen in one
 * place (tester feedback, 2026-12-08). The setup itself runs from useAutoPayoutSetup.
 *
 * Before the node runs it says what is really waiting: "Your passed batches wait for it" was shown to a worker who had
 * only taken the (unpaid) qualification test, who then looked for a payout that never existed.
 */
export function PayoutSetupPanel({ qualified, earnings, bare = false }: { qualified: boolean; earnings: EarningsData | null; bare?: boolean }) {
  const n = useFiberNode();
  const progress = n.setup.worker;
  const running = n.state.phase === "running" && n.registered;
  const waiting = waitingPayouts(earnings);
  const label = (help: ReactNode) => (
    <span className="inline-flex items-center gap-1.5">
      Payout channel <Help align="left">{help}</Help>
    </span>
  );
  const setupHelp = "TaskFiber sends your node a small testnet CKB grant for the channel's reserve, then opens a payment channel to it (1–3 minutes the first time). Payouts arrive through that channel.";
  if (!qualified) {
    return (
      <Block bare={bare} label={label(`${setupHelp} The qualification test itself is not paid.`)}>
        <p className="text-xs text-muted-foreground">Opens after you pass a qualification test.</p>
      </Block>
    );
  }
  if (!running) {
    return (
      <Block bare={bare} label={label(`${setupHelp} A batch you pass before it is open waits, and is paid once it is. Payouts nobody collects are voided after 24 hours.`)}>
        <Notice tone="warn">
          {waiting.count > 0 ? (
            <>
              <CkbAmount value={ckb(waiting.amount, 2)} /> is waiting for you. Start your Fiber node above to get it.
            </>
          ) : (
            "Start your Fiber node above to get paid."
          )}
        </Notice>
      </Block>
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
      <Block
        bare={bare}
        label={label(setupHelp)}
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
      </Block>
    );
  }
  return (
    <Block bare={bare} label={label(`${setupHelp} You can label meanwhile: a batch you pass now is paid once the channel is open.`)} right={<Spinner />}>
      {steps}
      {progress?.detail && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{progress.detail}</p>}
      {progress?.step === "error" && <Notice tone="error" className="mt-3">{progress.detail}</Notice>}
      {waiting.count > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          <CkbAmount value={ckb(waiting.amount, 2)} className="text-white" /> is sent once it is open.
        </p>
      )}
    </Block>
  );
}

/** The account's payouts, newest first, a page at a time. */
export function HistoryPanel({ data, pageSize = 8 }: { data: EarningsData | null; pageSize?: number }) {
  const { rows, page, pages, setPage, total } = usePaged(data?.transfers.filter((t) => t.kind === "payout"), pageSize);
  return (
    <Panel
      label={
        <span className="inline-flex items-center gap-1.5">
          Payout history
          <Help align="left">Each payout is a Fiber payment. Its payment hash is public; its preimage, shown after a batch is paid, is your receipt.</Help>
        </span>
      }
      right={total > 0 ? <span className="text-xs text-muted-foreground tabular">{plural(total, "payout")}</span> : undefined}
    >
      {total === 0 ? (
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
      <Pager page={page} pages={pages} onPage={setPage} />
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
  createdAt: number;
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
