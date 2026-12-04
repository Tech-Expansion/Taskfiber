"use client";

import Link from "next/link";
import { AccountGate } from "~/components/app/account-gate";
import { Display, Eyebrow, Tag, usePoll } from "~/components/app/kit";
import { CashOutPanel } from "~/components/node/cashout-panel";
import { NodePanel } from "~/components/node/node-panel";
import { EarningsPanel, HistoryPanel, PayoutSetupPanel, STANDING, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { ckb, pct, plural } from "~/lib/format";
import { CkbAmount } from "~/components/app/ckb-mark";
import { ProjectChips } from "~/components/work/project-facts";
import { TASK_NAMES } from "~/server/domain/categories";

export default function WorkPage() {
  return (
    <AccountGate role="worker">
      <WorkHome />
    </AccountGate>
  );
}

function WorkHome() {
  const projects = usePoll(() => api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects), 8_000);
  const earnings = usePoll(() => api<EarningsData>("/api/me/earnings"), 4_000);
  const qualified = !!projects.data?.some((p) => p.standing.status === "active" || p.standing.status === "blocked");
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-8">
        <div className="tf-in">
          <Eyebrow>Work</Eyebrow>
          <Display className="mt-3 text-4xl md:text-6xl">PICK A PROJECT</Display>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Batches of {projects.data?.[0]?.batchSize ?? 20} items. Two of them are hidden check items. Get both right and keep your
            accuracy at 80% or more, and the whole batch is paid to your Fiber node within seconds.
          </p>
        </div>
        <div className="grid gap-4">
          {projects.data?.length === 0 && <p className="text-sm text-muted-foreground">No open projects right now. Come back soon.</p>}
          {/* Projects with work left first; the rest after them, in their order. */}
          {projects.data?.slice().sort((a, b) => Number(b.itemsForYou > 0) - Number(a.itemsForYou > 0)).map((p, i) => {
            const s = STANDING[p.standing.status];
            const perBatch = BigInt(p.price) * BigInt(p.batchSize);
            return (
              <Link
                key={p.id}
                href={`/work/${p.id}`}
                className="glass rounded-2xl group relative grid gap-4 p-6 transition-all hover:-translate-y-0.5 hover:border-red-400/60 md:grid-cols-[1fr_auto] hover:glow-red"
              >
                <div>
                  <Eyebrow tone="muted">
                    {String(i + 1).padStart(2, "0")} / {TASK_NAMES[p.taskType]}
                  </Eyebrow>
                  <div className="mt-2 font-display text-2xl transition-colors group-hover:text-accent md:text-3xl">{p.title}</div>
                  {p.details.summary && <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">{p.details.summary}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Tag tone={s.tone}>{s.text}</Tag>
                    {p.standing.accuracy !== null && <Tag>accuracy {pct(p.standing.accuracy)}</Tag>}
                    {p.standing.tier && p.standing.tier !== "blocked" && <Tag>{p.standing.tier} trust</Tag>}
                    <Tag>{plural(p.itemsForYou, "item")} left for you</Tag>
                    <ProjectChips details={p.details} />
                  </div>
                  <div className="mt-3 text-xs text-muted-foreground">
                    by {p.details.organization || p.requester.name} · {p.requester.fundedProjects} funded project{p.requester.fundedProjects === 1 ? "" : "s"} · <CkbAmount value={ckb(p.requester.paidToWorkers, 2)} /> paid to workers in {plural(p.requester.payouts, "payout")}
                  </div>
                </div>
                <div className="text-left md:text-right">
                  <div className="font-display text-3xl tabular text-accent">
                    <CkbAmount value={ckb(p.price, 4)} />
                  </div>
                  <Eyebrow tone="muted">per label</Eyebrow>
                  <div className="mt-2 text-xs text-muted-foreground">up to <CkbAmount value={ckb(perBatch, 2)} /> per batch</div>
                </div>
              </Link>
            );
          })}
        </div>
        <HistoryPanel data={earnings.data} />
      </div>
      {/* On phones the node comes first: a new worker has to start it before anything is paid. */}
      <aside className="order-first space-y-4 lg:order-none">
        <NodePanel purpose="worker" />
        <EarningsPanel data={earnings.data} />
        <PayoutSetupPanel qualified={qualified} />
        <CashOutPanel />
      </aside>
    </div>
  );
}
