"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
// The browser Fiber node is CKBolt's, vendored byte for byte (vendor/ckbolt/SOURCE.md).
import { useNodeController } from "~/components/node/use-node-controller";
import { useNodeKey, type NodeKey } from "@/components/app/fiber-node/use-node-key";
import { readBrowserNodeConfig } from "@/lib/wallets/fiber-browser/config";
import { CkbRpcClient } from "@/lib/wallets/fiber-browser/ckb-rpc";
import { FIBER_CURRENCY } from "@/lib/wallets/fiber-browser/constants";
import { acceptHubChannel, HUB_ACCEPT_MESSAGE } from "@/lib/wallets/fiber-browser/hub-accept";
import { dialHub } from "@/lib/wallets/fiber-browser/hub-link";
import { canRunNode, checkIsolation, type IsolationReport } from "@/lib/wallets/fiber-browser/isolation";
import type { NodeState } from "@/lib/wallets/fiber-browser/node-controller";
import { dialableAddresses, needsTlsPeers } from "@/lib/wallets/fiber-browser/node-config";
import type { BrowserFiberNode } from "@/lib/wallets/fiber-browser/node-port";
import { api, ApiError, errorText } from "~/lib/api";
import { useAccount } from "~/components/app/account-provider";
import { nextSetupAction, ownRequestEnds, type SetupView } from "~/components/node/setup-plan";
import { openingDetail } from "~/components/node/setup-text";
import type { Currency } from "~/server/domain/assets";

/**
 * The visitor's own Fiber node, running in this tab (fiber-js 0.10.1 WASM through CKBolt's library), and everything
 * TaskFiber does with it:
 * - registers it with the platform (node id and funding lock, for grants);
 * - keeps it connected to the platform's node over WebSocket;
 * - answers invoice requests: every payout and refund waiting for this account gets an invoice made by this node;
 * - sets up the channel the platform pays into (grant → open → accept, docs/ARCHITECTURE.md "Node setup"), one per
 *   currency: a worker's RUSD channel is accepted by the node by itself (fnn's RUSD whitelist), and a requester's RUSD
 *   channel is opened by this node with its own RUSD (server/services/nodes.ts);
 * - pays the platform's funding invoices.
 * The keys never leave the browser: they are encrypted with the visitor's password (CKBolt keystore).
 */

export interface PlatformInfo {
  nodeId: string;
  network: string;
  dialAddrs: string[];
  payments: "fiber" | "fake";
}

export type SetupStep = "idle" | "grant" | "grant-sent" | "channel" | "accepting" | "need-funds" | "opening" | "ready" | "error";

/** The key of a setup in `setup`: "worker", "worker:RUSD", or "requester:<ref>". */
export const setupKey = (purpose: "worker" | "requester", ref?: string, currency: Currency = "CKB"): string =>
  purpose === "worker" ? (currency === "CKB" ? "worker" : `worker:${currency}`) : `requester:${ref}`;

export interface SetupProgress {
  step: SetupStep;
  detail: string | null;
}

interface NodeCtx {
  platform: PlatformInfo | null;
  platformError: string | null;
  isolation: IsolationReport | null;
  canRun: boolean;
  /**
   * fiber-js 0.10.1 needs Atomics.waitAsync in its database worker; without it the node panics at start (Firefox 141,
   * measured 2026-11-30). Chrome and Edge have it, Firefox since 145, Safari since 16.4; Firefox 159 and WebKit 27.2 run
   * the node (measured 2026-12-02).
   */
  hasWaitAsync: boolean;
  key: NodeKey;
  state: NodeState;
  node: BrowserFiberNode | null;
  connected: boolean;
  registered: boolean;
  startWithPassword: (password: string, confirmation?: string) => Promise<boolean>;
  setup: Record<string, SetupProgress>;
  /**
   * Sets up the channel for a purpose and ref. A ref "own:<id>" is a channel paid with the node's own CKB ("Open
   * channel"): no grant, and `shareCkb` is what the node puts in. A worker's `currency` picks its CKB or RUSD payout
   * channel; a requester's is the project's.
   */
  ensureSetup: (purpose: "worker" | "requester", ref?: string, opts?: { shareCkb?: number; currency?: Currency }) => Promise<boolean>;
  pay: (invoice: string) => Promise<{ ok: boolean; error: string | null }>;
  invoicesAnswered: number;
  responderError: string | null;
  /** Answers invoice requests now instead of at the next round (call it right after a batch passes). */
  kickInvoices: () => void;
}

const Ctx = createContext<NodeCtx | null>(null);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex32 = () => "0x" + Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
const SETUP_TIMEOUT_MS = 15 * 60_000;
/** After this node opens a requester's RUSD channel, how long the run waits for TaskFiber's node to list it before trying again. */
const SELF_OPEN_WAIT_MS = 3 * 60_000;
/** Base units (8 decimals, CKB and RUSD alike) → "12.5". */
const units = (n: bigint): string => {
  const frac = (n % 100_000_000n).toString().padStart(8, "0").replace(/0+$/, "");
  return `${n / 100_000_000n}${frac ? `.${frac}` : ""}`;
};

type UdtScript = { codeHash: string; hashType: "type" | "data" | "data1" | "data2"; args: string };

export function NodeProvider({ children }: { children: ReactNode }) {
  const { account } = useAccount();
  const config = useMemo(() => readBrowserNodeConfig(), []);
  const rpc = useMemo(() => new CkbRpcClient(config.ckbRpcUrl), [config]);
  const key = useNodeKey(config.network);
  const { controller, state } = useNodeController(config);
  const [platform, setPlatform] = useState<PlatformInfo | null>(null);
  const [platformError, setPlatformError] = useState<string | null>(null);
  const [isolation, setIsolation] = useState<IsolationReport | null>(null);
  const [hasWaitAsync, setHasWaitAsync] = useState(true);
  const [connected, setConnected] = useState(false);
  const [registeredFor, setRegisteredFor] = useState<string | null>(null);
  const [setup, setSetup] = useState<Record<string, SetupProgress>>({});
  const [invoicesAnswered, setInvoicesAnswered] = useState(0);
  const [responderError, setResponderError] = useState<string | null>(null);
  const inFlight = useRef(new Set<string>());
  const wake = useRef<(() => void) | null>(null);
  const setupRuns = useRef(new Map<string, Promise<boolean>>());

  const node = state.phase === "running" ? controller.node : null;
  const nodeId = state.info?.nodeId ?? null;

  useEffect(() => {
    setIsolation(checkIsolation());
    setHasWaitAsync(typeof (Atomics as unknown as { waitAsync?: unknown }).waitAsync === "function");
    api<PlatformInfo>("/api/platform")
      .then(setPlatform)
      // The server's own message is a full sentence; a network failure ("Load failed" in Safari) needs context.
      .catch((e) => setPlatformError(e instanceof ApiError ? errorText(e) : `TaskFiber cannot be reached (${errorText(e)}). Check your connection and reload.`));
  }, []);

  const dialAddrs = useMemo(() => {
    if (!platform || typeof window === "undefined") return [];
    return dialableAddresses(platform.dialAddrs, needsTlsPeers(window.location));
  }, [platform]);

  const startWithPassword = useCallback(
    async (password: string, confirmation?: string) => {
      const keys = confirmation === undefined ? await key.unlock(password) : await key.create(password, confirmation);
      if (!keys) return false;
      return controller.start(keys, dialAddrs);
    },
    [key, controller, dialAddrs],
  );

  // Register the running node with the platform, once per account and node.
  useEffect(() => {
    if (!node || !account || !state.info) return;
    const tag = `${account.id}:${state.info.nodeId}`;
    if (registeredFor === tag) return;
    let cancelled = false;
    api("/api/node", { body: { nodeId: state.info.nodeId, kind: "browser", fundingLock: state.info.fundingLockScript } })
      .then(() => !cancelled && setRegisteredFor(tag))
      .catch(() => undefined);
    key.rememberNode(state.info.nodeId, null);
    return () => {
      cancelled = true;
    };
  }, [node, account, state.info, registeredFor, key]);

  // Keep the node connected to the platform's node: a WASM node cannot listen, so it always dials.
  useEffect(() => {
    if (!node || !platform) return;
    let stop = false;
    const loop = async () => {
      while (!stop) {
        try {
          const peers = await node.listPeers();
          const ok = peers.includes(platform.nodeId.replace(/^0x/, "").toLowerCase());
          setConnected(ok);
          if (!ok) await dialHub(node, dialAddrs);
        } catch {
          setConnected(false);
        }
        await sleep(5_000);
      }
    };
    void loop();
    return () => {
      stop = true;
    };
  }, [node, platform, dialAddrs]);

  // Answer invoice requests: payouts and refunds the platform owes this account, paid to this node.
  const registered = !!account && !!nodeId && registeredFor === `${account.id}:${nodeId}`;
  useEffect(() => {
    if (!node || !registered) return;
    let stop = false;
    const loop = async () => {
      while (!stop) {
        try {
          const { requests } = await api<{ requests: { transferId: string; amount: string; description: string; udtTypeScript: UdtScript | null }[] }>(
            "/api/invoice-requests",
          );
          for (const r of requests) {
            if (inFlight.current.has(r.transferId)) continue;
            inFlight.current.add(r.transferId);
            try {
              const created = await node.newInvoice({
                amount: BigInt(r.amount),
                currency: FIBER_CURRENCY.testnet,
                preimage: hex32(),
                expirySeconds: 3_600,
                description: r.description,
                // An RUSD payout or refund: the invoice names RUSD's type script (the server checks it).
                udtTypeScript: r.udtTypeScript ?? null,
              });
              await api(`/api/transfers/${r.transferId}/invoice`, { body: { invoice: created.invoice } });
              setInvoicesAnswered((n) => n + 1);
              setResponderError(null);
            } catch (e) {
              setResponderError(errorText(e));
            } finally {
              // A request answered successfully disappears from the list; a failed one is tried again next round.
              setTimeout(() => inFlight.current.delete(r.transferId), 10_000);
            }
          }
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 401)) setResponderError(errorText(e));
        }
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 3_000);
          wake.current = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wake.current = null;
      }
    };
    void loop();
    return () => {
      stop = true;
    };
  }, [node, registered]);

  const progress = useCallback((k: string, step: SetupStep, detail: string | null = null) => {
    setSetup((s) => (s[k]?.step === step && s[k]?.detail === detail ? s : { ...s, [k]: { step, detail } }));
  }, []);

  /**
   * A requester's RUSD channel: this node opens it to TaskFiber's node with its own RUSD (the platform's node accepts it
   * by itself from 10 RUSD). First checks the node holds the RUSD and the CKB for its reserve on chain, and says what is
   * missing (the run keeps looking, so RUSD sent from the faucet meanwhile is picked up). Answers whether it opened.
   */
  const selfOpen = useCallback(
    async (k: string, plan: NonNullable<SetupView["selfOpen"]>): Promise<boolean> => {
      const n = controller.node;
      if (!n || !platform || !plan.udtTypeScript) return false;
      const lock = (await n.info()).fundingLockScript;
      const share = BigInt(plan.share);
      const [rusd, ckbBalance] = await Promise.all([rpc.tokenAmount(lock, plan.udtTypeScript), rpc.spendableCapacity(lock)]);
      if (rusd < share) {
        progress(
          k,
          "need-funds",
          `Your node needs ${units(share)} RUSD on chain to open this channel (it has ${units(rusd)}). Get testnet RUSD at the Stable++ faucet for your node's address (in the node menu); this page goes on once it arrives.`,
        );
        return false;
      }
      if (ckbBalance < BigInt(plan.ckbNeeded)) {
        progress(k, "need-funds", `Your node needs ${units(BigInt(plan.ckbNeeded))} CKB on chain for its side's reserve (it has ${units(ckbBalance)}).`);
        return false;
      }
      progress(k, "channel", "Your node is opening an RUSD channel to TaskFiber's node.");
      try {
        await n.openChannel({ peerId: platform.nodeId.replace(/^0x/, "").toLowerCase(), fundingAmount: share, isPublic: false, udtTypeScript: plan.udtTypeScript });
      } catch (e) {
        progress(k, "error", `Your node could not open the RUSD channel: ${errorText(e)}`);
        return false;
      }
      progress(k, "opening", "Your node opened the channel. Its funding transaction is confirming on CKB testnet.");
      return true;
    },
    [controller, platform, rpc, progress],
  );

  /** Grant → channel → accept, until the platform's channel to this node is ready. Safe to call again: one run per key. */
  const ensureSetup = useCallback(
    (purpose: "worker" | "requester", ref?: string, opts?: { shareCkb?: number; currency?: Currency }) => {
      const currency: Currency = opts?.currency ?? "CKB";
      const k = setupKey(purpose, ref, currency);
      const running = setupRuns.current.get(k);
      if (running) return running;
      // A channel paid with the node's own CKB: no grant to ask for, and nothing to wait out when the node lacks CKB.
      const own = purpose === "requester" && (ref ?? "").startsWith("own:");
      const run = (async () => {
        const end = Date.now() + SETUP_TIMEOUT_MS;
        const query = purpose === "worker" ? `purpose=worker&currency=${currency}` : `purpose=requester&ref=${encodeURIComponent(ref ?? "")}`;
        let accepted: string | null = null;
        let askedRefill = false;
        // When this run first saw the channel opening, to say so if it takes far longer than usual (setup-text.ts).
        let openingSince: number | null = null;
        // A channel TaskFiber opened that this node could not accept yet (its open arrived late): accepted again next round.
        let pendingAccept: { temporaryChannelId: string; fundingAmount: bigint } | null = null;
        // When this run opened a requester's RUSD channel itself: not again while TaskFiber's node has not listed it yet.
        let selfOpenedAt: number | null = null;
        while (Date.now() < end) {
          if (!controller.node) {
            progress(k, "error", "Start your Fiber node first.");
            return false;
          }
          try {
            const view = await api<SetupView>(`/api/node/setup?${query}`);
            const action = nextSetupAction(view, { accepted, pendingAccept: pendingAccept?.temporaryChannelId ?? null });
            if (action === "ready") {
              progress(k, "ready");
              return true;
            }
            if (action === "opening") {
              openingSince ??= Date.now();
              progress(k, "opening", openingDetail(Date.now() - openingSince));
            } else if (action === "ask-grant") {
              progress(k, "grant", "Asking TaskFiber for testnet CKB for your node's channel reserve.");
              await api("/api/node/grant", { body: { purpose, ref, currency } });
            } else if (action === "wait-grant") {
              progress(k, "grant-sent", view.grant?.txHash ? `Grant transaction ${view.grant.txHash.slice(0, 12)}… is confirming.` : "The grant is queued.");
            } else if (action === "self-open" && view.selfOpen) {
              if (selfOpenedAt !== null && Date.now() - selfOpenedAt < SELF_OPEN_WAIT_MS) {
                progress(k, "opening", "Your node opened the channel. Its funding transaction is confirming on CKB testnet.");
              } else if (await selfOpen(k, view.selfOpen)) {
                selfOpenedAt = Date.now();
              }
            } else {
              try {
                let target: { temporaryChannelId: string; fundingAmount: bigint } | null = pendingAccept;
                if (action === "open-channel" || !target) {
                  progress(k, "channel", "Asking TaskFiber's node to open a channel to yours.");
                  const { temporaryChannelId, peerShare, autoAccept } = await api<{ temporaryChannelId: string; peerShare: string; autoAccept?: boolean }>(
                    "/api/node/channel",
                    { body: { purpose, ref, ...(purpose === "worker" ? { currency } : {}), ...(opts?.shareCkb === undefined ? {} : { shareCkb: opts.shareCkb }) } },
                  );
                  // An RUSD channel: this node's fnn accepts it by itself (its RUSD whitelist), putting in no RUSD.
                  if (autoAccept) {
                    accepted = temporaryChannelId;
                    progress(k, "opening", "TaskFiber opened an RUSD channel to your node, which accepts it by itself. Its funding transaction is confirming on CKB testnet.");
                    await sleep(4_000);
                    continue;
                  }
                  target = { temporaryChannelId, fundingAmount: BigInt(peerShare) };
                }
                progress(k, "accepting", "Your node is accepting the channel.");
                pendingAccept = null;
                try {
                  await acceptHubChannel(controller.node, target);
                } catch (e) {
                  // TaskFiber's open has not reached this node within the accept retries (a slow phone or network): accept
                  // the same channel again next round, while TaskFiber still waits for it (setup-plan.ts).
                  if (e instanceof Error && e.message === HUB_ACCEPT_MESSAGE.NOT_ARRIVED) {
                    pendingAccept = target;
                    progress(k, "accepting", "TaskFiber's channel has not reached your node yet. Trying again.");
                    await sleep(4_000);
                    continue;
                  }
                  // The node could not put in the share it chose (its CKB moved, say): say why and stop. Pressing
                  // "Open channel" again picks up the same request while TaskFiber still waits on it.
                  if (own) {
                    progress(k, "error", `Your node could not accept the channel: ${errorText(e)}`);
                    return false;
                  }
                  throw e;
                }
                accepted = target.temporaryChannelId;
                progress(k, "opening", "Channel accepted. Its funding transaction is confirming on CKB testnet.");
              } catch (e) {
                // Not enough on chain yet (indexer lag), not connected yet, or already opening: wait and look again.
                const code = e instanceof ApiError ? e.code : null;
                // An own channel the server refuses (too little CKB on chain, too many channels, a bad share) does not
                // get better by waiting: say why and stop. A server or network hiccup does (setup-plan.ts).
                if (own && ownRequestEnds(e)) {
                  progress(k, "error", errorText(e));
                  return false;
                }
                if (code === "not_connected" && dialAddrs.length) await dialHub(controller.node, dialAddrs);
                // The confirmed grant was spent on a channel that is closed now (a cash-out): ask once for a refill.
                if (code === "fund_first" && !askedRefill) {
                  askedRefill = true;
                  await api("/api/node/grant", { body: { purpose, ref } }).catch((err) => progress(k, "error", errorText(err)));
                }
                if (code !== "fund_first" && code !== "not_connected" && code !== "channel_opening" && code !== "channel_exists") {
                  progress(k, "error", errorText(e));
                }
              }
            }
          } catch (e) {
            progress(k, "error", errorText(e));
          }
          await sleep(4_000);
        }
        progress(k, "error", "Setting up the channel took too long. Reload the page to try again.");
        return false;
      })();
      setupRuns.current.set(k, run);
      void run.finally(() => setupRuns.current.delete(k));
      return run;
    },
    [controller, progress, dialAddrs, selfOpen],
  );

  const pay = useCallback(
    async (invoice: string) => {
      const n = controller.node;
      if (!n) return { ok: false, error: "Start your Fiber node first." };
      try {
        const sent = await n.sendPayment(invoice.trim());
        const end = Date.now() + 60_000;
        let status = sent;
        while (status.status !== "Success" && status.status !== "Failed" && Date.now() < end) {
          await sleep(300);
          status = await n.getPayment(sent.paymentHash);
        }
        if (status.status === "Success") return { ok: true, error: null };
        return { ok: false, error: status.failedError ?? `Payment ${status.status.toLowerCase()}.` };
      } catch (e) {
        return { ok: false, error: errorText(e) };
      }
    },
    [controller],
  );

  const value: NodeCtx = {
    platform,
    platformError,
    isolation,
    canRun: isolation ? canRunNode(isolation) && hasWaitAsync : false,
    hasWaitAsync,
    key,
    state,
    node,
    connected,
    registered,
    startWithPassword,
    setup,
    ensureSetup,
    pay,
    invoicesAnswered,
    responderError,
    kickInvoices: () => wake.current?.(),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFiberNode(): NodeCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useFiberNode outside NodeProvider");
  return ctx;
}
