"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "~/components/app/account-provider";
import { Dot, navLinkClass, type DotTone } from "~/components/app/kit";
import { NodeStateShape } from "~/components/app/node-state-shape";
import { useFiberNode } from "~/components/node/node-provider";
import { cn } from "~/lib/utils";

// The same three places on every page and every screen. The operator page is linked from the landing page's footer.
const NAV = [
  { href: "/work", label: "Work" },
  { href: "/requester", label: "Request" },
  { href: "/developers", label: "API" },
];

export function nodeTone(phase: string, connected: boolean): DotTone {
  if (phase === "running") return connected ? "ok" : "warn";
  if (phase === "starting") return "busy";
  if (phase === "failed") return "bad";
  return "idle";
}


/**
 * The site's one header, on every page (root layout): the logo, Work, Request and API, the browser node's state and the
 * account. A visitor with no node in this browser sees no node state ("Node locked" would mean nothing to them yet).
 */
export function AppHeader() {
  const pathname = usePathname();
  const { account, signOut } = useAccount();
  const { state, connected, key } = useFiberNode();
  const showNode = !!key.record || state.phase !== "locked";
  const nodeText =
    state.phase === "running" ? (connected ? "Node online" : "Node connecting") : state.phase === "starting" ? "Node starting" : state.phase === "other-tab" ? "Node in other tab" : state.phase === "failed" ? "Node failed" : "Node locked";
  return (
    // pt: below the status bar of a phone with a notch (viewport-fit=cover); zero elsewhere.
    <header className="sticky top-0 z-40 border-b border-white/10 bg-background/55 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-8 sm:px-4 md:px-8">
        {/* Under 390 px (small Android phones, iPhone SE) the name is "TF", so the three links, the node and Exit fit. */}
        <Link href="/" aria-label="TaskFiber home" className="flex min-h-11 min-w-11 items-center gap-2">
          <span aria-hidden className="font-display text-base text-white min-[390px]:hidden">
            TF
          </span>
          <span aria-hidden className="hidden font-display text-base text-white min-[390px]:inline sm:text-xl">
            TASKFIBER
          </span>
          <span className="hidden font-display text-[9px] uppercase tracking-[0.2em] text-red-200/90 sm:inline">testnet</span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-6">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={pathname.startsWith(n.href) ? "page" : undefined}
              className={cn(
                navLinkClass,
                "inline-flex min-h-11 min-w-11 items-center justify-center px-1 text-[11px] sm:text-xs",
                pathname.startsWith(n.href) ? "text-red-400 glow-red-text" : "text-white",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-4">
          {showNode && (
            <>
              <span className="hidden items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 font-display text-[10px] uppercase tracking-wider text-white/80 md:inline-flex">
                <Dot tone={nodeTone(state.phase, connected)} />
                {nodeText}
              </span>
              {/* Phones: the node's state as a shape and a colour (no room for words); the words for screen readers. */}
              <span role="status" title={nodeText} className="inline-flex items-center md:hidden">
                <NodeStateShape tone={nodeTone(state.phase, connected)} />
                <span className="sr-only">{nodeText}</span>
              </span>
            </>
          )}
          {account && (
            <span className="flex items-center gap-1 border-l border-white/15 pl-1 sm:gap-3 sm:pl-4">
              <span className="hidden max-w-32 truncate text-sm text-white sm:inline">{account.name}</span>
              <button onClick={() => void signOut()} className={cn(navLinkClass, "inline-flex min-h-11 min-w-11 items-center justify-center text-[10px] text-muted-foreground")}>
                Exit
              </button>
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
