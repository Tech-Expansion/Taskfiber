"use client";

import { useState, type ReactNode } from "react";
import { Btn, CopyValue, Dot, Eyebrow, Help, Input, Notice, Panel, Spinner, useHydrated } from "~/components/app/kit";
import { nodeTone } from "~/components/app/node-state";
import { useFiberNode } from "~/components/node/node-provider";
import { NodeWallet } from "~/components/node/node-wallet";
import { short } from "~/lib/format";

/**
 * The visitor's browser Fiber node: create or unlock its key, start it, see it run, and (NodeWallet) its on-chain
 * address, balance and channels, with "Open channel". `suggestShareCkb`: the share a page needs from an own channel.
 */
export function NodePanel({
  purpose,
  suggestShareCkb,
  currency,
  children,
}: {
  /** Kept for callers; the panel is the same size everywhere since its notes moved into "?" popovers. */
  compact?: boolean;
  purpose: "worker" | "requester";
  suggestShareCkb?: number;
  /** The page's currency: RUSD shows the node's RUSD and leaves out "Open channel" (CKB only). */
  currency?: "CKB" | "RUSD";
  /** More sections inside the same card, under the node (the dashboard's payout channel and cash-out). */
  children?: ReactNode;
}) {
  const n = useFiberNode();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  // After hydration only: the key is read from localStorage on the client's first render, which the server cannot see.
  const hasKey = useHydrated() && !!n.key.record;

  const start = async () => {
    setBusy(true);
    try {
      await n.startWithPassword(password, hasKey ? undefined : confirm);
    } finally {
      setBusy(false);
      setPassword("");
      setConfirm("");
    }
  };

  const right = (
    <span className="inline-flex items-center gap-2 font-sans font-semibold text-[10px] uppercase tracking-wider text-muted-foreground">
      <Dot tone={nodeTone(n.state.phase, n.connected)} />
      {n.state.phase}
    </span>
  );

  if (n.isolation && !n.hasWaitAsync) {
    return (
      <Panel label="Your Fiber node" right={right}>
        <Notice tone="error" title="This browser cannot run a Fiber node">
          Update your browser to run a Fiber node: Chrome or Edge, Firefox 145+, or Safari 16.4+. The node (fiber-js) needs
          Atomics.waitAsync, which this version does not have.
        </Notice>
      </Panel>
    );
  }

  if (n.isolation && !n.canRun) {
    return (
      <Panel label="Your Fiber node" right={right}>
        <Notice tone="error" title="This browser cannot run the node here">
          The node needs a cross-origin isolated, secure page with SharedArrayBuffer. Use a current Chrome, Edge, Firefox or
          Safari over HTTPS (or localhost).
        </Notice>
      </Panel>
    );
  }

  const title = (help: string) => (
    <span className="inline-flex items-center gap-1.5">
      Your Fiber node <Help align="left">{help}</Help>
    </span>
  );

  if (n.state.phase === "running") {
    return (
      <Panel
        label={title(
          purpose === "worker"
            ? "Payouts land here. Keep this tab open while a payout is on its way; if you close it, payouts wait until you come back."
            : "Funding is paid from here and refunds come back here. Keep this tab open while a payment is on its way.",
        )}
        right={right}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <Eyebrow tone="muted">Node id</Eyebrow>
            <CopyValue value={n.state.info?.nodeId ?? ""} display={short(n.state.info?.nodeId, 8, 6)} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Eyebrow tone="muted">TaskFiber node</Eyebrow>
            <span className="inline-flex items-center gap-2 text-xs">
              <Dot tone={n.connected ? "ok" : "busy"} />
              {n.connected ? "Connected" : "Connecting"}
            </span>
          </div>
          {n.responderError && <Notice tone="warn">Invoice: {n.responderError}</Notice>}
          <NodeWallet purpose={purpose} suggestShareCkb={suggestShareCkb} currency={currency} />
          {children}
        </div>
      </Panel>
    );
  }

  if (n.state.phase === "starting") {
    return (
      <Panel label="Your Fiber node" right={right}>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <Spinner /> Starting the Fiber node in your browser (about 7 MB of WebAssembly the first time)…
        </div>
      </Panel>
    );
  }

  if (n.state.phase === "other-tab") {
    return (
      <Panel label="Your Fiber node" right={right}>
        <Notice tone="warn">Your node is already running in another tab of this browser. Use that tab, or close it and reload this one.</Notice>
      </Panel>
    );
  }

  return (
    <Panel
      label={title(
        hasKey
          ? "Your node's key is encrypted with your password in this browser and never leaves it. A lost password means a new node (testnet funds only)."
          : "A key is made in this browser and encrypted with your password (at least 12 characters). It never leaves the browser. Payouts land in this node.",
      )}
      right={right}
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <p className="text-xs text-muted-foreground">{hasKey ? "Unlock your node with its password." : "Runs in this browser. Nothing to install."}</p>
        <Input type="password" autoComplete={hasKey ? "current-password" : "new-password"} placeholder="Node password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {!hasKey && <Input type="password" autoComplete="new-password" placeholder="Repeat password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        <Btn tone="primary" type="submit" disabled={busy || n.key.busy || !password || !n.platform} className="w-full" chevron>
          {busy || n.key.busy ? "Working" : hasKey ? "Unlock & start node" : "Create & start node"}
        </Btn>
        {(n.key.error || n.state.error) && <Notice tone="error">{n.key.error ?? n.state.error}</Notice>}
        {n.platformError && <Notice tone="error">{n.platformError}</Notice>}
        {hasKey && n.key.record?.nodeId && <p className="text-xs text-muted-foreground">Node {short(n.key.record.nodeId, 8, 6)}</p>}
      </form>
      {children && <div className="mt-4 space-y-4">{children}</div>}
    </Panel>
  );
}
