"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "~/components/app/account-provider";
import { Dot, type DotTone } from "~/components/app/kit";
import { useFiberNode } from "~/components/node/node-provider";
import { cn } from "~/lib/utils";

// The operator view is a desktop tool: its link is hidden on phones, where the header has no room for it.
const NAV = [
  { href: "/work", label: "Work", phone: true },
  { href: "/requester", label: "Request", phone: true },
  { href: "/admin", label: "Admin", phone: false },
];

export function nodeTone(phase: string, connected: boolean): DotTone {
  if (phase === "running") return connected ? "ok" : "warn";
  if (phase === "starting") return "busy";
  if (phase === "failed") return "bad";
  return "idle";
}

/** The template's navigation: white capitals that turn red and glow on hover. */
export const navLinkClass = "font-display text-xs uppercase tracking-wider transition-all duration-300 hover:text-red-400 hover:glow-red-text";

export function AppHeader() {
  const pathname = usePathname();
  const { account, signOut } = useAccount();
  const { state, connected } = useFiberNode();
  const nodeText =
    state.phase === "running" ? (connected ? "Node online" : "Node connecting") : state.phase === "starting" ? "Node starting" : state.phase === "other-tab" ? "Node in other tab" : state.phase === "failed" ? "Node failed" : "Node locked";
  return (
    // pt: below the status bar of a phone with a notch (viewport-fit=cover); zero elsewhere.
    <header className="sticky top-0 z-40 border-b border-white/10 bg-background/55 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-8 sm:px-4 md:px-8">
        <Link href="/" className="flex min-h-11 items-center gap-2">
          <span className="font-display text-base text-white sm:text-xl">TASKFIBER</span>
          <span className="hidden font-display text-[9px] uppercase tracking-[0.2em] text-red-200/90 sm:inline">testnet</span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-6">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                navLinkClass,
                "min-h-11 min-w-11 items-center justify-center px-1 text-[11px] sm:text-xs",
                n.phone ? "inline-flex" : "hidden sm:inline-flex",
                pathname.startsWith(n.href) ? "text-red-400 glow-red-text" : "text-white",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-4">
          <span className="hidden items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 font-display text-[10px] uppercase tracking-wider text-white/80 md:inline-flex">
            <Dot tone={nodeTone(state.phase, connected)} />
            {nodeText}
          </span>
          {/* Phones: the node's state as a dot, its words for screen readers and on long press. */}
          <span role="status" title={nodeText} className="inline-flex items-center md:hidden">
            <Dot tone={nodeTone(state.phase, connected)} />
            <span className="sr-only">{nodeText}</span>
          </span>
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
