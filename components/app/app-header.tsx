"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard } from "lucide-react";
import { useAccount } from "~/components/app/account-provider";
import { navLinkClass, useHydrated } from "~/components/app/kit";
import { NodeBadge } from "~/components/app/node-badge";
import { ThemeToggle } from "~/components/app/theme";
import { useFiberNode } from "~/components/node/node-provider";
import { cn } from "~/lib/utils";

// The same places on every page and every screen, the dashboard first. The operator page is linked
// from the landing page's footer. The dashboard is an icon on phones, where its name does not fit.
const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/work", label: "Work" },
  { href: "/requester", label: "Request" },
  { href: "/developers", label: "API" },
];

/**
 * The site's one header, on every page (root layout): the logo, the four places, the browser node (NodeBadge: a button
 * that opens the whole node card) and the account. A visitor with no account and no node in this browser
 * sees no node button ("Node locked" would mean nothing to them yet); with an account it reads "Set up node".
 */
export function AppHeader() {
  const pathname = usePathname();
  const { account, signOut } = useAccount();
  const { state, key } = useFiberNode();
  const hydrated = useHydrated();
  // The node menu once there is an account (a new worker sets the node up from it), or whenever this browser has a node.
  const showNode = hydrated && (!!account || !!key.record || state.phase !== "locked");
  return (
    // pt: below the status bar of a phone with a notch (viewport-fit=cover); zero elsewhere.
    // Opaque enough that a sticky panel passing under it (the API page's dark code) does not show through; solid in the light
    // CKB theme, where a dark panel would show through any transparency.
    <header className="sticky top-0 z-40 border-b border-white/10 bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-md [.ckb_&]:bg-background">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:gap-6 sm:px-4 md:px-8 lg:gap-8">
        {/* Phones show "TF", so the four links, the theme switch, the node and Exit fit. */}
        <Link href="/" aria-label="TaskFiber home" className="flex min-h-11 min-w-11 items-center gap-2">
          <span aria-hidden className="font-display text-base text-white sm:hidden">
            TF
          </span>
          <span aria-hidden className="hidden font-display text-xl text-white sm:inline">
            TASKFIBER
          </span>
          <span className="hidden font-display text-[9px] uppercase tracking-[0.2em] text-red-200/90 sm:inline">testnet</span>
        </Link>
        <nav className="flex items-center gap-0.5 sm:gap-6">
          {NAV.map((n) => {
            const current = pathname.startsWith(n.href);
            const Icon = n.icon;
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={current ? "page" : undefined}
                aria-label={Icon ? n.label : undefined}
                className={cn(
                  navLinkClass,
                  "inline-flex min-h-11 min-w-11 items-center justify-center px-1 text-[11px] sm:text-xs",
                  current ? "text-red-400 glow-red-text" : "text-white",
                )}
              >
                {Icon ? (
                  <>
                    <Icon className="size-4 sm:hidden" aria-hidden="true" />
                    <span className="hidden sm:inline">{n.label}</span>
                  </>
                ) : (
                  n.label
                )}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-4">
          <ThemeToggle />
          {showNode && <NodeBadge />}
          {/* Phones: Exit sits at the bottom of the node menu, so the four places, the theme and the node fit 360 px. */}
          {account && (
            <span className={cn("items-center gap-1 border-l border-white/15 pl-1 sm:flex sm:gap-3 sm:pl-4", showNode ? "hidden" : "flex")}>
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
