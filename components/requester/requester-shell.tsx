"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useAccount } from "~/components/app/account-provider";
import { stickyAside, usePoll } from "~/components/app/kit";
import { SectionNav, type SectionNavGroup } from "~/components/app/section-nav";
import { PROJECT_STATUS, type ProjectRow } from "~/components/requester/project-row";
import { api } from "~/lib/api";
import { cn } from "~/lib/utils";

/**
 * The frame of every Request page (app/(app)/requester/layout.tsx), laid out like the API page and like Label Studio's
 * and Labelbox's project lists: a sticky column at the left with the section's links and the requester's projects,
 * each with its state, so moving between projects is one click.
 */
export function RequesterShell({ children }: { children: ReactNode }) {
  const { account, demo } = useAccount();
  const id = account?.id ?? null;
  // Read again on every page change too, so a project created a moment ago is listed when its page opens.
  const pathname = usePathname();
  const projects = usePoll(() => (id ? api<{ projects: ProjectRow[] }>("/api/projects").then((r) => r.projects) : Promise.resolve(null)), 10_000, [id, pathname]);
  const list = [...(projects.data ?? [])].sort((a, b) => b.createdAt - a.createdAt);

  const groups: SectionNavGroup[] = [
    {
      title: "Request",
      items: [
        { href: "/requester", label: "All projects", exact: true, meta: projects.data ? projects.data.length : undefined },
        ...(demo ? [] : [{ href: "/requester/new", label: "New project" }]),
      ],
    },
    {
      title: "Your projects",
      items: list.map((p) => ({ href: `/requester/${p.id}`, label: p.title, tone: PROJECT_STATUS[p.status].tone })),
      empty: account ? "Your projects show here once you create one." : "Start an account to create projects.",
    },
    { title: "Developers", items: [{ href: "/developers", label: "API and webhooks" }] },
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-10">
      <aside className={cn("min-w-0", stickyAside)}>
        <SectionNav label="Request" groups={groups} />
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
