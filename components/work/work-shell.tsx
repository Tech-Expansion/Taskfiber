"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAccount } from "~/components/app/account-provider";
import { stickyAside, usePoll } from "~/components/app/kit";
import { SectionNav, type SectionNavGroup } from "~/components/app/section-nav";
import { STANDING, useAutoPayoutSetup, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { cn } from "~/lib/utils";

/**
 * The frame of every Work page (app/(app)/work/layout.tsx), laid out like the API page: a sticky column at the left with
 * the section's links and the projects this worker can label; the page at the right. The browser Fiber node and the
 * payout channel are in the header's node menu; the payout channel setup still starts here, on
 * every Work page, once the worker has qualified (useAutoPayoutSetup).
 */
export function WorkShell({ children }: { children: ReactNode }) {
  const { account } = useAccount();
  const id = account?.id ?? null;
  // Read again on every page change too, so a project qualified for a moment ago is listed at once.
  const pathname = usePathname();
  const projects = usePoll(() => (id ? api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects) : Promise.resolve(null)), 10_000, [id, pathname]);
  const mine = (projects.data ?? []).filter((p) => p.standing.status === "active" || p.standing.status === "qualifying");
  const qualified = !!projects.data?.some((p) => p.standing.status === "active" || p.standing.status === "blocked");
  useAutoPayoutSetup(qualified);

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
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
