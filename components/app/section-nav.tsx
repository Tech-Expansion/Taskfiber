"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Dot, type DotTone } from "~/components/app/kit";
import { cn } from "~/lib/utils";

export interface SectionNavItem {
  href: string;
  label: string;
  /** A state dot before the label (a project's status). */
  tone?: DotTone;
  /** A count or short note at the right. */
  meta?: ReactNode;
  /** Exact match only (a section's index page), so "/work" is not current on "/work/earnings". */
  exact?: boolean;
}

export interface SectionNavGroup {
  title: string;
  items: SectionNavItem[];
  /** Shown under the title when the group has no items. */
  empty?: ReactNode;
}

function isCurrent(pathname: string, item: SectionNavItem): boolean {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * A section's own navigation, styled like the API reference's sidebar and the big
 * labelling platforms: group titles, then links, the current one on a soft background. Laptops show it as a
 * column; phones and tablets as one row of pills that scrolls sideways, so it never pushes the page down.
 */
export function SectionNav({ groups, label }: { groups: SectionNavGroup[]; label: string }) {
  const pathname = usePathname();
  const flat = groups.flatMap((g) => g.items);
  return (
    <>
      <nav aria-label={label} className="hidden space-y-5 lg:block">
        {groups.map((g) => (
          <div key={g.title}>
            <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{g.title}</div>
            {g.items.length === 0 && g.empty ? <p className="px-2 text-xs leading-relaxed text-muted-foreground">{g.empty}</p> : null}
            <ul className="space-y-px">
              {g.items.map((i) => {
                const current = isCurrent(pathname, i);
                return (
                  <li key={i.href}>
                    <Link
                      href={i.href}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex min-h-9 items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors",
                        current ? "bg-white/10 font-medium text-white" : "text-white/70 hover:bg-white/5 hover:text-white",
                      )}
                    >
                      {i.tone && <Dot tone={i.tone} />}
                      <span className="min-w-0 flex-1 truncate">{i.label}</span>
                      {i.meta !== undefined && <span className="shrink-0 text-xs tabular text-muted-foreground">{i.meta}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 lg:hidden">
        <ul className="flex w-max gap-2 pb-1">
          {flat.map((i) => {
            const current = isCurrent(pathname, i);
            return (
              <li key={i.href}>
                <Link
                  href={i.href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-sm transition-colors",
                    current ? "border-white/30 bg-white/10 font-medium text-white" : "border-white/12 text-white/75 hover:border-white/25",
                  )}
                >
                  {i.tone && <Dot tone={i.tone} />}
                  <span className="max-w-48 truncate">{i.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

/**
 * A page's title row, like the API page's: a modest title, one line of context, the page's actions at the right.
 * Replaces the poster titles (Display) on the app pages; the landing page keeps those.
 */
export function PageHeader({ title, description, actions, crumbs, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; crumbs?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-white/10 pb-5", className)}>
      <div className="min-w-0 space-y-1.5">
        {crumbs && <div className="text-xs text-muted-foreground">{crumbs}</div>}
        <h1 className="text-3xl font-semibold tracking-tight text-white text-balance">{title}</h1>
        {description && <div className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A link back up the section, for PageHeader's crumbs. */
export function Crumb({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="-my-2 inline-flex min-h-9 items-center hover:text-white">
      {children}
    </Link>
  );
}

/** Underlined tabs (GitHub, Labelbox): the classes for Radix's TabsList and TabsTrigger (components/ui/tabs.tsx). */
export const tabListClass = "h-auto w-full justify-start gap-5 overflow-x-auto rounded-none border-b border-white/10 bg-transparent p-0";
export const tabTriggerClass =
  "h-auto flex-none rounded-none border-0 bg-transparent px-0 pb-2.5 pt-0 text-sm font-medium text-muted-foreground shadow-none data-[state=active]:bg-transparent data-[state=active]:text-white data-[state=active]:shadow-[inset_0_-2px_0_var(--accent)] dark:data-[state=active]:bg-transparent";

/** The open tab, kept in the address (#results), so a link or a reload opens the same tab. */
export function useHashTab<K extends string>(keys: readonly K[], fallback: K): [K, (k: K) => void] {
  const [tab, setTab] = useState<K>(fallback);
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as K;
      setTab(keys.includes(h) ? h : fallback);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [keys, fallback]);
  return [
    tab,
    (k: K) => {
      setTab(k);
      window.history.replaceState(null, "", k === fallback ? window.location.pathname : `#${k}`);
    },
  ];
}
