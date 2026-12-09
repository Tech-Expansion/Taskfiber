"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
// Vendored CKBolt code: channel state names.
import { CHANNEL_STATE } from "@/lib/wallets/fiber-browser/constants";
import { CopyValue, Dot, Eyebrow, Spinner, type DotTone } from "~/components/app/kit";
import { NodeStateShape } from "~/components/app/node-state-shape";
import { LiquidityBar } from "~/components/node/liquidity-bar";
import { useFiberNode } from "~/components/node/node-provider";
import { usePlatformChannels } from "~/components/node/node-wallet";
import { short } from "~/lib/format";

export function nodeTone(phase: string, connected: boolean): DotTone {
  if (phase === "running") return connected ? "ok" : "warn";
  if (phase === "starting") return "busy";
  if (phase === "failed") return "bad";
  return "idle";
}

export function nodeText(phase: string, connected: boolean): string {
  if (phase === "running") return connected ? "Node online" : "Node connecting";
  if (phase === "starting") return "Node starting";
  if (phase === "other-tab") return "Node in other tab";
  if (phase === "failed") return "Node failed";
  return "Node locked";
}

/**
 * The header's node state. Hovering it (or tapping it, on a phone) opens a card with the node's id, whether it is
 * connected to TaskFiber's node, and its channels' balance, with a link to the dashboard (tester feedback, 2026-12-08).
 * The card polls the node's channels only while it is open.
 */
export function NodeBadge() {
  const { state, connected } = useFiberNode();
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const open = hovered || pinned;
  const tone = nodeTone(state.phase, connected);
  const text = nodeText(state.phase, connected);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) {
        setPinned(false);
        setHovered(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      // Mouse only: a tap also fires pointerenter, and the click that follows would close the card at once.
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        if (leave.current) clearTimeout(leave.current);
        setHovered(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        leave.current = setTimeout(() => setHovered(false), 250);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls="node-quick-info"
        onClick={() => setPinned((p) => !(p || hovered))}
        className="inline-flex min-h-11 min-w-11 items-center justify-center md:min-w-0"
      >
        <span className="hidden items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-white/80 transition-colors hover:border-white/30 hover:text-white md:inline-flex">
          <Dot tone={tone} />
          {text}
        </span>
        {/* Phones: the node's state as a shape and a colour (no room for words); the words for screen readers. */}
        <span className="inline-flex items-center md:hidden">
          <NodeStateShape tone={tone} />
        </span>
        <span className="sr-only md:hidden">{text}</span>
      </button>
      {open && <NodeQuickInfo onNavigate={() => (setPinned(false), setHovered(false))} />}
    </div>
  );
}

function NodeQuickInfo({ onNavigate }: { onNavigate: () => void }) {
  const n = useFiberNode();
  const running = n.state.phase === "running";
  return (
    <div
      id="node-quick-info"
      role="dialog"
      aria-label="Your Fiber node"
      className="fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top))] z-50 space-y-3 rounded-2xl border border-white/15 bg-card p-4 shadow-2xl shadow-black/70 [text-shadow:none] tf-in md:absolute md:inset-x-auto md:right-0 md:top-full md:mt-1 md:w-80"
    >
      <div className="flex items-center justify-between gap-3">
        <Eyebrow tone="muted">Your Fiber node</Eyebrow>
        <span className="inline-flex items-center gap-2 text-xs text-white/80">
          <Dot tone={nodeTone(n.state.phase, n.connected)} />
          {capitalize(nodeText(n.state.phase, n.connected).replace(/^Node /, ""))}
        </span>
      </div>
      {running ? <RunningInfo /> : <p className="text-xs leading-relaxed text-muted-foreground">{lockedText(n.state.phase)}</p>}
      <Link
        href="/dashboard"
        onClick={onNavigate}
        className="-mb-2 inline-flex min-h-11 items-center gap-1 text-xs font-semibold uppercase tracking-wider text-white hover:text-red-300"
      >
        Open dashboard <ArrowUpRight className="size-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function lockedText(phase: string): string {
  if (phase === "starting") return "Starting the node in this tab.";
  if (phase === "other-tab") return "Your node runs in another tab of this browser. Use that tab, or close it and reload this one.";
  if (phase === "failed") return "The node stopped with an error. Reload the page and unlock it again.";
  return "Your node is locked. Unlock it with its password on the dashboard or the Work page to receive payouts.";
}

function RunningInfo() {
  const n = useFiberNode();
  const { channels, canPay, canReceive } = usePlatformChannels();
  const ready = (channels ?? []).filter((c) => c.state === CHANNEL_STATE.READY).length;
  const opening = (channels ?? []).filter((c) => c.state !== CHANNEL_STATE.READY && c.state !== CHANNEL_STATE.SHUTTING_DOWN).length;
  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground">Node id</span>
        <CopyValue value={n.state.info?.nodeId ?? ""} display={short(n.state.info?.nodeId, 8, 6)} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground">TaskFiber node</span>
        <span className="inline-flex items-center gap-2">
          <Dot tone={n.connected ? "ok" : "busy"} />
          {n.connected ? "Connected" : "Connecting"}
        </span>
      </div>
      <div className="space-y-2 border-t border-white/10 pt-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">Channels with TaskFiber</span>
          {channels === null ? (
            <Spinner />
          ) : (
            <span className="inline-flex items-center gap-2">
              <Dot tone={ready > 0 ? "ok" : opening > 0 ? "busy" : "idle"} />
              {ready > 0 ? `${ready} open` : opening > 0 ? "Opening" : "None yet"}
            </span>
          )}
        </div>
        {ready > 0 && <LiquidityBar pay={canPay} receive={canReceive} />}
      </div>
    </div>
  );
}
