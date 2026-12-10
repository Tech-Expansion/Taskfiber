"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAccount } from "~/components/app/account-provider";
import { stickyAside, usePoll } from "~/components/app/kit";
import { SectionNav, type SectionNavGroup } from "~/components/app/section-nav";
import { NodePanel } from "~/components/node/node-panel";
import { PayoutSetupPanel, STANDING, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { cn } from "~/lib/utils";

/**
 * The frame of every Work page (app/(app)/work/layout.tsx), laid out like the API page: a sticky column at the left with
 * the section's links, the projects this worker can label, the browser Fiber node and the payout channel; the page at the
 * right. The node and the channel live here, once for the whole section, so the page itself is free for the work.
 *
 * PayoutSetupPanel starts the payout channel setup once the worker has qualified (its effect), so it must stay mounted
 * on every Work page: here it is. Phones and tablets show the column first, as the old right-hand column was, because a
 * new worker has to start the node before anything is paid.
 */
export function WorkShell({ children }: { children: ReactNode }) {
  const { account } = useAccount();
  const id = account?.id ?? null;
  // Read again on every page change too, so a project qualified for a moment ago is listed at once.
  const pathname = usePathname();
  const projects = usePoll(() => (id ? api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects) : Promise.resolve(null)), 10_000, [id, pathname]);
  const earnings = usePoll(() => (id ? api<EarningsData>("/api/me/earnings") : Promise.resolve(null)), 4_000, [id]);
  const mine = (projects.data ?? []).filter((p) => p.standing.status === "active" || p.standing.status === "qualifying");
  const qualified = !!projects.data?.some((p) => p.standing.status === "active" || p.standing.status === "blocked");

  const groups: SectionNavGroup[] = [
    {
      title: "Work",
      items: [
        { href: "/work", label: "Find work", exact: true, meta: projects.data ? projects.data.length : undefined },
        { href: "/work/earnings", label: "Earnings" },
      ],
    },
    {
      title: "Your projects",
      items: mine.map((p) => ({ href: `/work/${p.id}`, label: p.title, tone: STANDING[p.standing.status].tone, meta: p.itemsForYou })),
      empty: "Pass a project's qualification test and it shows here.",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[272px_minmax(0,1fr)] lg:gap-10">
      <aside className={cn("min-w-0 space-y-4", stickyAside)}>
        <SectionNav label="Work" groups={groups} />
        {account && (
          <div className="space-y-4 lg:border-t lg:border-white/10 lg:pt-4">
            <NodePanel purpose="worker" compact />
            <PayoutSetupPanel qualified={qualified} earnings={earnings.data} />
          </div>
        )}
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
