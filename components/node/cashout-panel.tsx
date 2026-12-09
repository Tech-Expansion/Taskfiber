"use client";

import { useState } from "react";
import { toast } from "sonner";
// Vendored CKBolt code: address parsing and the channel list of the browser node.
import { addressToScript } from "@/lib/wallets/fiber-browser/ckb-address";
import { CHANNEL_STATE } from "@/lib/wallets/fiber-browser/constants";
import type { NodeChannel } from "@/lib/wallets/fiber-browser/node-port";
import { Block, Btn, Help, Input, usePoll } from "~/components/app/kit";
import { useFiberNode } from "~/components/node/node-provider";
import { errorText } from "~/lib/api";
import { ckb } from "~/lib/format";
import { CkbAmount } from "~/components/app/ckb-mark";

/**
 * Cash-out (docs/PRD.md W7): closes the node's channel with TaskFiber cooperatively and sends this node's whole share
 * (earnings plus its reserve) to a CKB address the worker chooses (shutdown_channel with close_script). From there,
 * ecosystem tools (Twine, Dular, exchanges) take over; on testnet this is where the story ends.
 */
export function CashOutPanel({ bare = false }: { bare?: boolean }) {
  const n = useFiberNode();
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const platformId = n.platform?.nodeId.replace(/^0x/, "").toLowerCase();
  const channels = usePoll<NodeChannel[]>(
    async () => ((await n.node?.listChannels()) ?? []).filter((c) => c.peerId === platformId && c.udtTypeScript === null),
    6_000,
    [n.node, platformId],
  );
  if (!n.node) return null;
  const ready = channels.data?.filter((c) => c.state === CHANNEL_STATE.READY) ?? [];
  const closing = channels.data?.filter((c) => c.state === CHANNEL_STATE.SHUTTING_DOWN) ?? [];
  const total = ready.reduce((t, c) => t + c.localBalance, 0n);

  const cashOut = async () => {
    let script;
    try {
      const parsed = addressToScript(address);
      if (parsed.network !== "testnet") throw new Error("Use a CKB testnet address (ckt1…).");
      script = parsed.script;
    } catch (e) {
      toast.error(errorText(e));
      return;
    }
    if (!confirm(`Close your payout channel and send ${ckb(total, 4)} CKB to ${address.slice(0, 14)}…? New payouts need a new channel.`)) return;
    setBusy(true);
    try {
      for (const c of ready) await n.node!.shutdownChannel(c.channelId, script);
      toast.success("Closing. The CKB arrives at your address once the closing transaction confirms (about a minute).");
      channels.reload();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Block
      bare={bare}
      label={
        <span className="inline-flex items-center gap-1.5">
          Cash out
          <Help align="left">
            Closes your payout channel and sends your whole share, earnings plus your node&apos;s channel reserve, to a CKB address. From a CKB
            wallet, tools such as Twine or Dular turn CKB into local currency (mainnet). New payouts then need a new channel.
          </Help>
        </span>
      }
    >
      {ready.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {closing.length ? "Your channel is closing; the CKB is on its way to your address." : "No payout channel yet. Earnings arrive in the channel TaskFiber opens to your node."}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="font-display text-2xl tabular">
            <CkbAmount value={ckb(total, 4)} /> <span className="text-base text-muted-foreground">in your channel</span>
          </div>
          <Input placeholder="Your CKB testnet address (ckt1…)" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Btn onClick={() => void cashOut()} disabled={busy || !address.trim()} className="w-full">
            Close channel & send to address
          </Btn>
        </div>
      )}
    </Block>
  );
}
