"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AccountGate } from "~/components/app/account-gate";
import { Btn, CopyValue, Display, Dot, Eyebrow, Help, Notice, Panel, Spinner, StatusBadge, usePoll } from "~/components/app/kit";
import { Crumb, PageHeader } from "~/components/app/section-nav";
import { openNodeMenu } from "~/components/app/node-badge";
import { setupKey, useFiberNode } from "~/components/node/node-provider";
import type { Currency } from "~/server/domain/assets";
import { Labeler, type Answer, type ShownItem } from "~/components/work/labeler";
import { STANDING, TRANSFER_TEXT, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
import { TASK_NAMES } from "~/server/domain/categories";
import { ProjectAbout, ProjectProgress } from "~/components/work/project-facts";
import { api, errorText } from "~/lib/api";
import { ckb, pct } from "~/lib/format";
import { Amount } from "~/components/app/ckb-mark";

interface Qualification {
  id: string;
  items: ShownItem[];
  submitted: boolean;
  result: { passed: boolean; correct: number; total: number } | null;
}

interface Batch {
  id: string;
  projectId: string;
  status: "open" | "passed" | "failed" | "expired";
  expiresAt: number;
  items: ShownItem[];
}

interface BatchResult {
  batchId: string;
  status: "passed" | "failed";
  failure: "gold_miss" | "low_accuracy" | null;
  goldCorrect: number;
  goldTotal: number;
  accuracy: number;
  tier: "high" | "medium" | "blocked";
  blocked: boolean;
  payout: { id: string; amount: string } | null;
  submittedAt: number;
}

export default function ProjectWorkPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  return (
    <AccountGate role="worker">
      <ProjectWork projectId={projectId} />
    </AccountGate>
  );
}

/**
 * Where the worker's payouts stand before a batch: whether the node runs and the payout channel is open. A worker can
 * label before either is ready (the batch's payout waits, docs/ARCHITECTURE.md "Batch payout"), but should know that
 * the money waits for them.
 */
/** Whether the node runs and its payout channel in the project's currency is open. */
function useNodeReadiness(currency: Currency): "no-node" | "no-channel" | "ready" {
  const n = useFiberNode();
  if (n.state.phase !== "running") return "no-node";
  return n.setup[setupKey("worker", undefined, currency)]?.step === "ready" ? "ready" : "no-channel";
}

function ProjectWork({ projectId }: { projectId: string }) {
  const { kickInvoices } = useFiberNode();
  // One project by id, so the link of an unlisted project works too.
  const projectQ = usePoll(() => api<{ project: WorkerProject }>(`/api/work/projects/${projectId}`).then((r) => r.project), 10_000, [projectId]);
  const readiness = useNodeReadiness(projectQ.data?.currency ?? "CKB");
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 1_000);
  const project = projectQ.data;
  // A project marked sensitive: the worker confirms before the test shows any item (server/services/work.ts).
  const [acceptSensitive, setAcceptSensitive] = useState(false);
  const [qualification, setQualification] = useState<Qualification | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const status = project?.standing.status;

  useEffect(() => {
    if (status === "qualifying" && !qualification) {
      void api<{ qualification: Qualification | null }>(`/api/work/projects/${projectId}/qualification`).then((r) => setQualification(r.qualification));
    }
  }, [status, qualification, projectId]);

  const startQualification = async () => {
    setBusy(true);
    try {
      const r = await api<{ qualification: Qualification }>(`/api/work/projects/${projectId}/qualification`, { body: { acceptSensitive } });
      setQualification(r.qualification);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const submitQualification = async (answers: Answer[]) => {
    setBusy(true);
    try {
      const r = await api<{ result: { passed: boolean; correct: number; total: number; accuracy: number } }>(`/api/work/projects/${projectId}/qualification/submit`, {
        body: { answers: Object.fromEntries(answers.map((a) => [a.itemId, a.value])) },
      });
      setQualification((q) => (q ? { ...q, submitted: true, result: r.result } : q));
      projectQ.reload();
      if (r.result.passed) toast.success(`Qualified: ${r.result.correct}/${r.result.total}. Your payout channel is being set up.`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const nextBatch = useCallback(async () => {
    setBusy(true);
    setRefusal(null);
    setResult(null);
    try {
      const r = await api<{ batch: Batch }>(`/api/work/projects/${projectId}/batch`, { method: "POST" });
      setBatch(r.batch);
    } catch (e) {
      setRefusal(errorText(e));
      setBatch(null);
    } finally {
      setBusy(false);
    }
  }, [projectId]);

  const submitBatch = async (answers: Answer[]) => {
    if (!batch) return;
    setBusy(true);
    try {
      const r = await api<{ result: Omit<BatchResult, "submittedAt"> }>(`/api/work/batches/${batch.id}/submit`, { body: { answers } });
      setResult({ ...r.result, submittedAt: Date.now() });
      if (r.result.payout) kickInvoices();
      setBatch(null);
      projectQ.reload();
      earnings.reload();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!projectQ.data && !projectQ.error) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (!project) {
    return (
      <div className="py-16">
        <Notice tone="warn">This project is not open for work. <Link className="underline" href="/work">Back to projects</Link></Notice>
      </div>
    );
  }

  let main: React.ReactNode;
  if (result) main = <BatchResultView result={result} earnings={earnings.data} readiness={readiness} onNext={nextBatch} busy={busy} />;
  else if (batch)
    main = (
      <Labeler
        key={batch.id}
        items={batch.items}
        taskType={project.taskType}
        labelSet={project.labelSet}
        instructions={project.instructions}
        heading={`Batch ${batch.id.replace(/^bat_/, "").slice(0, 4).toUpperCase()} · ${batch.items.length} items · 2 are hidden checks`}
        submitLabel="Submit batch"
        busy={busy}
        onSubmit={submitBatch}
        expiresAt={batch.expiresAt}
        instructionsKey={projectId}
      />
    );
  else if (status === "none")
    main = (
      <div className="space-y-6 tf-in">
        <h2 className="text-xl font-semibold tracking-tight text-white">Qualification test</h2>
        <p className="-mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
          {project.rules.qualificationItems} items with known answers. Get at least {project.rules.qualificationPass} right to unlock paid batches; the test
          itself is not paid. 9 or 10 makes you a high-trust worker: your labels count on their own, with a 20% random audit.
        </p>
        <Panel label="Instructions">
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{project.instructions}</p>
        </Panel>
        <ProjectAbout project={project} />
        {project.details.sensitive && (
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border-l-2 border-amber-400 bg-card/80 px-4 py-3 text-sm text-amber-100/90">
            <input type="checkbox" checked={acceptSensitive} onChange={(e) => setAcceptSensitive(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-amber-400" />
            The requester says this project may contain sensitive content. I want to see it.
          </label>
        )}
        <Btn tone="primary" size="lg" onClick={() => void startQualification()} disabled={busy || (project.details.sensitive && !acceptSensitive)} chevron>
          Start qualification
        </Btn>
      </div>
    );
  else if (status === "qualifying" && qualification && !qualification.submitted)
    main = (
      <Labeler
        items={qualification.items}
        taskType={project.taskType}
        labelSet={project.labelSet}
        instructions={project.instructions}
        heading="Qualification · 10 items · 8 to pass"
        submitLabel="Submit test"
        busy={busy}
        onSubmit={submitQualification}
        instructionsKey={projectId}
      />
    );
  else if (status === "failed")
    main = (
      <Notice tone="error" title="Not qualified">
        You scored below 8/10 on this project's qualification test. Each worker gets one attempt per project.
      </Notice>
    );
  else if (status === "blocked")
    main = (
      <Notice tone="error" title="Blocked on this project">
        Your accuracy on hidden check items fell to {pct(project.standing.accuracy)}, below the 80% minimum. Batches you were
        already paid for stay paid.
      </Notice>
    );
  else if (status === "active")
    main = (
      <div className="space-y-6 tf-in">
        <h2 className="text-xl font-semibold tracking-tight text-white">Ready for a batch</h2>
        <dl className="grid max-w-xl grid-cols-3 gap-4">
          <div className="space-y-1">
            <dt>
              <Eyebrow tone="muted">Accuracy</Eyebrow>
            </dt>
            <dd className="text-lg font-semibold tabular text-white">{pct(project.standing.accuracy)}</dd>
          </div>
          <div className="space-y-1">
            <dt>
              <Eyebrow tone="muted">Trust</Eyebrow>
            </dt>
            <dd className="text-lg font-semibold capitalize text-white">{project.standing.tier ?? "—"}</dd>
          </div>
          <div className="space-y-1">
            <dt>
              <Eyebrow tone="muted">Full batch pays</Eyebrow>
            </dt>
            <dd className="text-lg font-semibold tabular text-white">
              <Amount value={ckb(BigInt(project.price) * BigInt(project.batchSize), 2)} currency={project.currency ?? "CKB"} />
            </dd>
          </div>
        </dl>
        <ProjectProgress progress={project.progress} itemsForYou={project.itemsForYou} className="max-w-xl" />
        {readiness === "no-node" && (
          <Notice tone="warn">
            <span className="inline-flex flex-wrap items-center gap-1.5">
              Start your Fiber node first: payouts are sent to it.
              <Help>You can label now, but a batch you pass waits for your node (up to 24 hours) before it is paid.</Help>
              <button type="button" onClick={openNodeMenu} className="ml-1 inline-flex min-h-8 items-center rounded-full border border-current/40 px-3 text-xs font-medium hover:bg-white/10">
                Open your node
              </button>
            </span>
          </Notice>
        )}
        {readiness === "no-channel" && (
          <Notice>Your payout channel is opening (1–3 minutes). Batches you pass now are paid once it is open.</Notice>
        )}
        {refusal && <Notice tone="warn">{refusal}</Notice>}
        <Btn tone="primary" size="lg" onClick={() => void nextBatch()} disabled={busy} chevron>
          {project.openBatchId ? "Continue your batch" : "Get a batch"}
        </Btn>
        <ProjectAbout project={project} />
      </div>
    );
  else
    main = (
      <div className="flex min-h-[30vh] items-center justify-center">
        <Spinner />
      </div>
    );

  // The node and the payout channel are in the header's node menu (components/app/node-badge.tsx).
  return (
    <div className="min-w-0">
      <PageHeader
        crumbs={<Crumb href="/work">← Find work</Crumb>}
        title={project.title}
        description={`${TASK_NAMES[project.taskType]} · by ${project.details.organization || project.requester.name}`}
        actions={<StatusBadge tone={STANDING[project.standing.status].tone}>{STANDING[project.standing.status].text}</StatusBadge>}
      />
      {main}
    </div>
  );
}

function BatchResultView({
  result,
  earnings,
  readiness,
  onNext,
  busy,
}: {
  result: BatchResult;
  earnings: EarningsData | null;
  readiness: ReturnType<typeof useNodeReadiness>;
  onNext: () => void;
  busy: boolean;
}) {
  const payout = result.payout ? earnings?.transfers.find((t) => t.id === result.payout!.id) : null;
  const paid = payout?.status === "paid";
  const [paidIn, setPaidIn] = useState<number | null>(null);
  useEffect(() => {
    if (paid && paidIn === null) setPaidIn(Date.now() - result.submittedAt);
  }, [paid, paidIn, result.submittedAt]);

  if (result.status === "failed") {
    return (
      <div className="space-y-6 tf-in">
        <Eyebrow>Batch result</Eyebrow>
        <Display className="text-5xl text-destructive md:text-6xl">NOT PAID</Display>
        <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
          {result.failure === "low_accuracy"
            ? `Your accuracy on hidden check items is now ${pct(result.accuracy)}, below the 80% minimum. You are blocked on this project.`
            : `${result.goldCorrect} of ${result.goldTotal} hidden check items were right; a batch is paid only when all are. Your accuracy is ${pct(result.accuracy)}.`}
        </p>
        {!result.blocked && (
          <Btn tone="outline" onClick={onNext} disabled={busy} chevron>
            Next batch
          </Btn>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-6 tf-in">
      <Eyebrow>Batch result · checks {result.goldCorrect}/{result.goldTotal} · accuracy {pct(result.accuracy)}</Eyebrow>
      <Display className={paid ? "text-5xl text-emerald-300 md:text-7xl" : "text-5xl md:text-7xl"}>
        {paid ? (
          <>
            PAID <Amount value={ckb(result.payout?.amount, 4)} currency={payout?.currency ?? "CKB"} />
          </>
        ) : (
          "PASSED"
        )}
      </Display>
      <Panel label="Fiber payout">
        <div className="space-y-3">
          <div className="flex items-center gap-3 text-xs">
            <Dot tone={payout ? TRANSFER_TEXT[payout.status].tone : "busy"} />
            {payout ? TRANSFER_TEXT[payout.status].text : "Creating your payout"}
            {paidIn !== null && <span className="text-muted-foreground">· {(paidIn / 1000).toFixed(1)} s after you submitted</span>}
          </div>
          {payout?.lastError && !paid && <p className="text-xs text-muted-foreground">{payout.lastError}</p>}
          {payout && !paid && readiness === "no-node" && (
            <Notice tone="warn">
              Your Fiber node is not running, so this payout waits. Start it from the node button at the top: it is sent once your payout
              channel is open (unclaimed payouts are voided after 24 hours).{" "}
              <button type="button" onClick={openNodeMenu} className="ml-1 inline-flex min-h-8 items-center rounded-full border border-current/40 px-3 text-xs font-medium hover:bg-white/10">
                Open your node
              </button>
            </Notice>
          )}
          {payout && !paid && readiness === "no-channel" && <Notice>Sent as soon as your payout channel is open (1–3 minutes the first time).</Notice>}
          {payout?.paymentHash && (
            <div className="grid gap-1">
              <Eyebrow tone="muted">Payment hash</Eyebrow>
              <CopyValue value={payout.paymentHash} />
            </div>
          )}
          {payout?.preimage && (
            <div className="grid gap-1">
              <Eyebrow tone="muted">Preimage (your receipt)</Eyebrow>
              <CopyValue value={payout.preimage} />
            </div>
          )}
        </div>
      </Panel>
      <Btn tone="primary" onClick={onNext} disabled={busy} chevron>
        Next batch
      </Btn>
    </div>
  );
}
