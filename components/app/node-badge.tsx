"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useAccount } from "~/components/app/account-provider";
import { Dot, navLinkClass, usePoll } from "~/components/app/kit";
import { nodeText, nodeTone } from "~/components/app/node-state";
import { NodeStateShape } from "~/components/app/node-state-shape";
import { CashOutPanel } from "~/components/node/cashout-panel";
import { NodePanel } from "~/components/node/node-panel";
import { useFiberNode } from "~/components/node/node-provider";
import { PayoutSetupPanel, type EarningsData, type WorkerProject } from "~/components/work/worker-side";
import { api } from "~/lib/api";
import { cn } from "~/lib/utils";

const OPEN_EVENT = "tf:open-node-menu";

/** Opens the header's node menu from anywhere on the page ("Start your Fiber node" notices). */
export function openNodeMenu(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/**
 * The browser Fiber node, from the header. The button shows the node's state; a click opens the whole node card under it: create or unlock, the
 * wallet and channels, the payout channel and cash-out. It closes on a click outside or Escape. Pages that need the node
 * (a payout waiting, a refund) open it with openNodeMenu().
 *
 * data-payout-channel says when the worker's payout channel is open, as the card's own panel did, so a test can wait
 * for it without opening the menu.
 */
export function NodeBadge() {
  const n = useFiberNode();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const hasKey = !!n.key.record;
  const tone = nodeTone(n.state.phase, n.connected);
  const text = !hasKey && n.state.phase === "locked" ? "Set up node" : nodeText(n.state.phase, n.connected);
  const payout = n.setup.worker?.step === "ready" ? "open" : n.setup.worker ? "opening" : undefined;

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="node-menu"
        aria-label={`Your Fiber node: ${text}`}
        data-node-menu
        data-payout-channel={payout}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-11 min-w-11 items-center justify-center md:min-w-0"
      >
        <span
          className={cn(
            "hidden items-center gap-2 rounded-full border px-3 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors md:inline-flex",
            open ? "border-white/40 bg-white/10 text-white" : "border-white/15 bg-white/5 text-white/80 hover:border-white/30 hover:text-white",
          )}
        >
          <Dot tone={tone} />
          {text}
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </span>
        {/* Phones: the node's state as a shape and a colour (no room for words); the words for screen readers. */}
        <span className="inline-flex items-center md:hidden">
          <NodeStateShape tone={tone} />
        </span>
        <span className="sr-only md:hidden">{text}</span>
      </button>
      {open && <NodeMenu />}
    </div>
  );
}

/** The menu's card: the node, and for a worker the payout channel; cash-out for anyone whose node holds CKB. */
function NodeMenu() {
  const { account, signOut } = useAccount();
  const pathname = usePathname();
  const purpose = pathname.startsWith("/requester") ? "requester" : "worker";
  const id = account?.id ?? null;
  // Read only while the menu is open: whether the worker has qualified anywhere, and payouts waiting for the node.
  const projects = usePoll(() => (id && purpose === "worker" ? api<{ projects: WorkerProject[] }>("/api/work/projects").then((r) => r.projects) : Promise.resolve(null)), 10_000, [id, purpose]);
  const earnings = usePoll(() => (id && purpose === "worker" ? api<EarningsData>("/api/me/earnings") : Promise.resolve(null)), 5_000, [id, purpose]);
  const qualified = !!projects.data?.some((p) => p.standing.status === "active" || p.standing.status === "blocked");
  return (
    <div
      id="node-menu"
      role="dialog"
      aria-label="Your Fiber node"
      className="fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top))] z-50 rounded-2xl bg-card max-h-[calc(100dvh-5rem-env(safe-area-inset-top))] overflow-y-auto overscroll-contain rounded-2xl shadow-2xl shadow-black/70 [text-shadow:none] tf-in md:absolute md:inset-x-auto md:right-0 md:top-full md:mt-2 md:w-[400px] md:max-h-[calc(100dvh-6rem)]"
    >
      <NodePanel purpose={purpose}>
        {account && purpose === "worker" && <PayoutSetupPanel bare qualified={qualified} earnings={earnings.data} />}
        {account && <CashOutPanel bare />}
      </NodePanel>
      {/* Phones only: the header has no room for the account (app-header.tsx). */}
      {account && (
        <div className="flex items-center justify-between gap-3 border-t border-white/10 px-5 py-3 text-sm sm:hidden">
          <span className="min-w-0 truncate text-muted-foreground">
            Signed in as <span className="text-white">{account.name}</span>
          </span>
          <button type="button" onClick={() => void signOut()} className={cn(navLinkClass, "inline-flex min-h-11 items-center px-2 text-[11px] text-white")}>
            Exit
          </button>
        </div>
      )}
    </div>
  );
}
