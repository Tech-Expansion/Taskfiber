"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "~/components/app/account-provider";
import { Dot, type DotTone } from "~/components/app/kit";
import { useFiberNode } from "~/components/node/node-provider";
import { cn } from "~/lib/utils";

const NAV = [
  { href: "/work", label: "Work" },
  { href: "/requester", label: "Request" },
  { href: "/admin", label: "Admin" },
];

export function nodeTone(phase: string, connected: boolean): DotTone {
  if (phase === "running") return connected ? "ok" : "warn";
  if (phase === "starting") return "busy";
  if (phase === "failed") return "bad";
  return "idle";
}

export function AppHeader() {
  const pathname = usePathname();
  const { account, signOut } = useAccount();
  const { state, connected } = useFiberNode();
  const nodeText =
    state.phase === "running" ? (connected ? "Node online" : "Node connecting") : state.phase === "starting" ? "Node starting" : state.phase === "other-tab" ? "Node in other tab" : state.phase === "failed" ? "Node failed" : "Node locked";
  return (
    <header className="sticky top-0 z-40 border-b border-border/40 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:gap-6 md:px-8">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="font-display text-2xl tracking-wide">TASKFIBER</span>
          <span className="hidden font-mono text-[9px] uppercase tracking-[0.3em] text-accent sm:inline">testnet</span>
        </Link>
        <nav className="flex items-center gap-3 sm:gap-5">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                "font-mono text-[10px] uppercase tracking-widest transition-colors",
                pathname.startsWith(n.href) ? "text-accent" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-4">
          <span className="hidden items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground md:inline-flex">
            <Dot tone={nodeTone(state.phase, connected)} />
            {nodeText}
          </span>
          {account && (
            <span className="flex items-center gap-3 border-l border-border/50 pl-3 sm:pl-4">
              <span className="hidden max-w-32 truncate font-mono text-[11px] text-foreground sm:inline">{account.name}</span>
              <button onClick={() => void signOut()} className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground hover:text-accent">
                Exit
              </button>
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
