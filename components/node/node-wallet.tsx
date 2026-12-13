"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowUpRight } from "lucide-react";
// Vendored CKBolt code: the node's address, its on-chain balance (a public CKB RPC) and channel state names.
import { scriptToAddress } from "@/lib/wallets/fiber-browser/ckb-address";
import { CkbRpcClient } from "@/lib/wallets/fiber-browser/ckb-rpc";
import { channelStateLabel } from "@/lib/wallets/fiber-browser/channels";
import { readBrowserNodeConfig } from "@/lib/wallets/fiber-browser/config";
import { CHANNEL_STATE } from "@/lib/wallets/fiber-browser/constants";
import type { NodeChannel } from "@/lib/wallets/fiber-browser/node-port";
import { Btn, CopyValue, Dot, Eyebrow, Field, Help, Input, Notice, Spinner, usePoll } from "~/components/app/kit";
import { Amount, CkbAmount } from "~/components/app/ckb-mark";
import { useFiberNode } from "~/components/node/node-provider";
import { LiquidityBar } from "~/components/node/liquidity-bar";
import { Qr } from "~/components/requester/qr";
import { ckb } from "~/lib/format";
import { defaultShare, parseShare, shareProblem } from "~/server/domain/own-channel";
import { currencyOfScript, RUSD_FAUCET_URL, RUSD_TESTNET_SCRIPT, type Currency } from "~/server/domain/assets";

const EXPLORER = "https://testnet.explorer.nervos.org/address/";
const FAUCET = "https://faucet.nervos.org/";

/** A ref for one "Open channel" request: "own:" and 12 lower-case letters and digits (server/services/nodes.ts). */
function ownRef(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return "own:" + Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

/**
 * The node's channels with TaskFiber's node in `currency` (closed ones left out; "all": CKB and RUSD), polled while the
 * node runs. `canPay` and `canReceive` add up its ready channels in that currency.
 */
export function usePlatformChannels(currency: Currency | "all" = "CKB") {
  const n = useFiberNode();
  const platformId = n.platform?.nodeId.replace(/^0x/, "").toLowerCase();
  const poll = usePoll<NodeChannel[]>(
    async () =>
      ((await n.node?.listChannels()) ?? []).filter((c) => {
        const cur = currencyOfScript(c.udtTypeScript);
        return c.peerId === platformId && cur !== null && (currency === "all" || cur === currency) && c.state !== CHANNEL_STATE.CLOSED;
      }),
    6_000,
    [n.node, platformId, currency],
  );
  const ready = (poll.data ?? []).filter((c) => c.state === CHANNEL_STATE.READY);
  return {
    channels: poll.data,
    reload: poll.reload,
    canPay: ready.reduce((t, c) => t + c.localBalance, 0n),
    canReceive: ready.reduce((t, c) => t + c.remoteBalance, 0n),
  };
}

/**
 * Under "Your Fiber node", while it runs: its on-chain address (send testnet CKB here), its on-chain balance, its
 * channels with TaskFiber (each ready one as a bar: what the node can pay, what it can receive), and, on requester
 * pages, "Open channel": TaskFiber's node opens a channel to this node, which accepts with a share of its own on-chain
 * CKB (no grant). `suggestShareCkb`: the share a page needs, such as a project's budget plus the channel reserve.
 *
 * Worker pages do not offer "Open channel": TaskFiber opens the payout channel itself after the qualification ("Payout
 * channel"), and a second button there only raised the question of why one would need it (tester feedback,
 * 2026-12-08). On requester pages it is the main action while the node has no channel, and a quieter "Open another
 * channel", with the reason to, once it has one.
 */
export function NodeWallet({ purpose, suggestShareCkb, currency }: { purpose: "worker" | "requester"; suggestShareCkb?: number; currency?: Currency }) {
  const n = useFiberNode();
  const config = useMemo(() => readBrowserNodeConfig(), []);
  const rpc = useMemo(() => new CkbRpcClient(config.ckbRpcUrl), [config]);
  const lock = n.state.info?.fundingLockScript ?? null;
  const address = useMemo(() => (lock ? scriptToAddress(lock, config.network) : null), [lock, config]);
  const balance = usePoll<bigint | null>(async () => (lock ? rpc.spendableCapacity(lock) : null), 15_000, [lock, rpc]);
  // RUSD on chain: what a requester's node opens its RUSD channel with (shown once there is any, or on an RUSD page).
  const rusdBalance = usePoll<bigint | null>(async () => (lock ? rpc.tokenAmount(lock, RUSD_TESTNET_SCRIPT) : null), 15_000, [lock, rpc]);
  const { channels, reload: reloadChannels } = usePlatformChannels("all");
  const { canPay } = usePlatformChannels("CKB");
  const [showQr, setShowQr] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [shareText, setShareText] = useState<string | null>(null);
  const [ref, setRef] = useState<string | null>(null);
  const progress = ref ? n.setup[`requester:${ref}`] : undefined;
  // True from the press until the run ends. Not read from the progress step: a run that hits a server hiccup reports
  // "error" and keeps going, and the form must not start a second run beside it.
  const [busy, setBusy] = useState(false);

  if (!n.node || !address) return null;
  const hasReady = (channels ?? []).some((c) => c.state === CHANNEL_STATE.READY && c.udtTypeScript === null);
  const rusd = rusdBalance.data ?? null;
  const showRusd = currency === "RUSD" || (rusd !== null && rusd > 0n) || (channels ?? []).some((c) => c.udtTypeScript !== null);
  const onChain = balance.data ?? null;
  const text = shareText ?? String(defaultShare(onChain, suggestShareCkb));
  const share = parseShare(text);
  const problem = shareProblem(share, onChain);

  const open = async () => {
    if (share === null || problem) return;
    const r = ownRef();
    setRef(r);
    setBusy(true);
    try {
      const ok = await n.ensureSetup("requester", r, { shareCkb: share });
      if (ok) {
        toast.success("Channel open: your node can pay TaskFiber from it.");
        setFormOpen(false);
        setShareText(null);
      }
    } finally {
      setBusy(false);
      reloadChannels();
      balance.reload();
    }
  };

  return (
    <div className="space-y-4 border-t border-white/10 pt-4" data-node-wallet data-node-address={address}>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5">
            <Eyebrow tone="muted">On-chain address</Eyebrow>
            <Help align="left">
              Testnet CKB sent here (from the{" "}
              <a href={FAUCET} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                faucet
              </a>{" "}
              or TaskFiber&apos;s grants) is what the node puts into its channels.
            </Help>
          </span>
          <a
            href={EXPLORER + address}
            target="_blank"
            rel="noreferrer"
            className="-my-3 inline-flex min-h-11 items-center gap-1 text-xs text-muted-foreground hover:text-red-300"
          >
            Explorer <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
        </div>
        <div className="flex min-w-0 items-center justify-between gap-3">
          <CopyValue value={address} display={`${address.slice(0, 12)}…${address.slice(-8)}`} className="min-w-0" />
          <button type="button" onClick={() => setShowQr((s) => !s)} className="-my-3 min-h-11 shrink-0 text-xs text-muted-foreground hover:text-red-300">
            {showQr ? "Hide QR" : "QR"}
          </button>
        </div>
        {showQr && <Qr value={address} size={168} alt="Your node's CKB address as a QR code" />}
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="text-xs text-muted-foreground">On chain</span>
          <span className="text-sm tabular" data-node-balance={onChain === null ? "" : onChain.toString()}>
            {onChain === null ? (balance.error ? "unavailable" : <Spinner />) : <CkbAmount value={ckb(onChain, 4)} />}
          </span>
        </div>
        {showRusd && (
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              RUSD on chain
              <Help align="left">
                RUSD is a dollar stablecoin on CKB testnet. Your node opens a channel in it to fund a project priced in RUSD. Get some at the{" "}
                <a href={RUSD_FAUCET_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  Stable++ faucet
                </a>{" "}
                for this address.
              </Help>
            </span>
            <span className="text-sm tabular" data-node-rusd={rusd === null ? "" : rusd.toString()}>
              {rusd === null ? (rusdBalance.error ? "unavailable" : <Spinner />) : <Amount value={ckb(rusd, 4)} currency="RUSD" />}
            </span>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Eyebrow tone="muted">Channels with TaskFiber</Eyebrow>
        {channels === null ? (
          <Spinner />
        ) : channels.length === 0 ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {purpose === "worker" ? "No channel yet. TaskFiber opens your payout channel after you pass a qualification test." : "No channel yet."}
          </p>
        ) : (
          <ul className="space-y-3" data-node-channels>
            {channels.map((c) => (
              <li key={c.channelId} className="space-y-1.5 text-xs" data-channel-state={c.state} data-channel-currency={currencyOfScript(c.udtTypeScript) ?? ""}>
                <span className="inline-flex items-center gap-2">
                  <Dot tone={c.state === CHANNEL_STATE.READY ? "ok" : c.state === CHANNEL_STATE.SHUTTING_DOWN ? "idle" : "busy"} />
                  {channelStateLabel(c.state)}
                  {c.udtTypeScript !== null && <span className="text-[0.85em] font-semibold text-emerald-300/90">RUSD</span>}
                </span>
                {c.state === CHANNEL_STATE.READY && <LiquidityBar pay={c.localBalance} receive={c.remoteBalance} currency={currencyOfScript(c.udtTypeScript) ?? "CKB"} />}
              </li>
            ))}
          </ul>
        )}
      </div>

      {purpose === "worker" || currency === "RUSD" ? null : !formOpen && !busy ? (
        hasReady ? (
          <div className="flex items-center gap-1">
            <Btn size="sm" tone="ghost" onClick={() => setFormOpen(true)} className="-ml-4">
              Open another channel
            </Btn>
            <Help>
              Only needed when your channels cannot pay what a project needs: together they can pay <CkbAmount value={ckb(canPay, 2)} /> now.
            </Help>
          </div>
        ) : (
          <Btn size="sm" onClick={() => setFormOpen(true)} className="w-full">
            Open a channel
          </Btn>
        )
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          <Field
            label="Your node puts in (CKB)"
            hint={
              <>
                TaskFiber&apos;s node opens the channel with some CKB of its own; your node adds this much from its on-chain
                CKB. About 100 CKB of it stays in the channel as its reserve, the rest pays projects. It all comes back to
                the node when the channel closes.
                {suggestShareCkb !== undefined && ` To fund this project from the channel, put in at least ${Math.ceil(suggestShareCkb)} CKB.`}
              </>
            }
          >
            <Input inputMode="numeric" value={text} onChange={(e) => setShareText(e.target.value)} disabled={busy} aria-label="CKB your node puts into the channel" />
          </Field>
          {problem && share !== null && <p className="text-xs text-amber-200/90">{problem}</p>}
          <div className="flex gap-2">
            <Btn tone="primary" size="sm" type="submit" disabled={busy || share === null || !!problem || !n.connected} className="flex-1">
              {busy ? "Opening" : "Open channel"}
            </Btn>
            {!busy && (
              <Btn tone="ghost" size="sm" type="button" onClick={() => setFormOpen(false)}>
                Cancel
              </Btn>
            )}
          </div>
          {busy && (
            <p className="text-xs text-muted-foreground">
              <Spinner className="mr-2 align-middle" />
              {progress?.step === "error" ? `${progress.detail} Trying again.` : (progress?.detail ?? "Starting.")}
            </p>
          )}
          {!busy && progress?.step === "error" && <Notice tone="error">{progress.detail}</Notice>}
        </form>
      )}
    </div>
  );
}
