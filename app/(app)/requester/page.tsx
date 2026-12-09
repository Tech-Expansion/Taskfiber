"use client";

import Link from "next/link";
import { AccountGate } from "~/components/app/account-gate";
import { useAccount } from "~/components/app/account-provider";
import { Bar, BtnLink, Display, Eyebrow, Tag, usePoll, type DotTone } from "~/components/app/kit";
import { api } from "~/lib/api";
import { ckb } from "~/lib/format";
import { TASK_NAMES, type TaskType } from "~/server/domain/categories";

interface ProjectRow {
  id: string;
  title: string;
  taskType: TaskType;
  status: "funding" | "active" | "closing" | "closed";
  price: string;
  createdAt: number;
  escrow: { funded: string; reserved: string; rewards: string; fees: string; refunded: string; available: string };
  estimate: { total: string; expectedLabels: number };
}

const STATUS: Record<ProjectRow["status"], { text: string; tone: DotTone }> = {
  funding: { text: "Waiting for funding", tone: "warn" },
  active: { text: "Live", tone: "ok" },
  closing: { text: "Closing · refunding", tone: "busy" },
  closed: { text: "Closed", tone: "idle" },
};

export default function RequesterPage() {
  return (
    <AccountGate role="requester">
      <RequesterHome />
    </AccountGate>
  );
}

function RequesterHome() {
  const { demo } = useAccount();
  const { data } = usePoll(() => api<{ projects: ProjectRow[] }>("/api/projects").then((r) => r.projects), 6_000);
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-6 tf-in">
        <div>
          <Eyebrow>Your projects</Eyebrow>
          <Display className="mt-3 text-4xl md:text-6xl">LABELS, VERIFIED</Display>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Fund once over Fiber. Workers are paid per batch that passes hidden checks; you see each result only after its worker
            is paid, and get back what you did not spend.
          </p>
          <Link href="/developers" className="mt-2 inline-flex min-h-11 items-center text-sm text-white/80 underline decoration-white/30 underline-offset-4 hover:text-red-300">
            Working from code? Use the API and webhooks
          </Link>
        </div>
        {demo ? (
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            Shared demo requester: read-only. Exit (top right) to start your own project.
          </p>
        ) : (
          <BtnLink href="/requester/new" tone="primary" size="lg" chevron>
            New project
          </BtnLink>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {data?.length === 0 && <p className="text-sm text-muted-foreground">No projects yet.</p>}
        {data?.map((p) => {
          const spent = BigInt(p.escrow.rewards) + BigInt(p.escrow.fees);
          const funded = BigInt(p.escrow.funded);
          return (
            <Link key={p.id} href={`/requester/${p.id}`} className="glass rounded-2xl group p-6 transition-all hover:-translate-y-0.5 hover:border-red-400/60 hover:glow-red">
              <Eyebrow tone="muted">{TASK_NAMES[p.taskType]}</Eyebrow>
              <div className="mt-2 font-sans font-semibold tracking-tight text-2xl group-hover:text-accent">{p.title}</div>
              <div className="mt-3">
                <Tag tone={STATUS[p.status].tone}>{STATUS[p.status].text}</Tag>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-4 text-xs text-muted-foreground">
                <div>
                  <div className="font-display text-xl text-foreground tabular">{ckb(funded, 2)}</div>funded
                </div>
                <div>
                  <div className="font-display text-xl text-foreground tabular">{ckb(spent, 2)}</div>spent
                </div>
                <div>
                  <div className="font-display text-xl text-foreground tabular">{ckb(p.escrow.available, 2)}</div>available
                </div>
              </div>
              <Bar className="mt-4" value={Number(spent)} max={Number(funded || BigInt(p.estimate.total))} />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
