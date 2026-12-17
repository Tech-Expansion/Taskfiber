"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Btn, CopyValue, Eyebrow, Input, Notice, Panel, Spinner } from "~/components/app/kit";
import { Amount, CkbMark } from "~/components/app/ckb-mark";
import { useFiberNode } from "~/components/node/node-provider";
import { usePlatformChannels } from "~/components/node/node-wallet";
import { currencyOf, type Dashboard } from "~/components/requester/project-dashboard";
import { Qr } from "~/components/requester/qr";
import { api, errorText } from "~/lib/api";
import { ckb, short } from "~/lib/format";
import { RUSD_FAUCET_URL, type Currency } from "~/server/domain/assets";

/**
 * Funding: from the requester's browser node (over its channels with TaskFiber when they can pay the budget, else after
 * a grant and a channel sized to it), or from any other Fiber node by invoice. The node's own panel sits beside this one.
 */
export function FundingPanel({ d, onChange }: { d: Dashboard; onChange: () => void }) {
  const n = useFiberNode();
  const [invoice, setInvoice] = useState<{ invoice: string; amount: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const setup = n.setup[`requester:${d.project.id}`];
  const currency = currencyOf(d);
  const { canPay } = usePlatformChannels(currency);
  const covered = canPay >= BigInt(d.estimate.total);

  const getInvoice = async () => {
    const r = await api<{ funding: { invoice: string; amount: string } }>(`/api/projects/${d.project.id}/funding`, { body: {} });
    setInvoice(r.funding);
    return r.funding;
  };

  const fundWithNode = async () => {
    setBusy(true);
    try {
      const ready = await n.ensureSetup("requester", d.project.id);
      if (!ready) return;
      const f = await getInvoice();
      const r = await n.pay(f.invoice);
      if (r.ok) {
        toast.success("Funded over Fiber.");
        onChange();
      } else toast.error(`Payment failed: ${r.error}`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label="Fund the project">
      <div className="space-y-4" data-funding-panel>
        <div className="font-display text-4xl text-white tabular">
          <Amount value={ckb(d.estimate.total, 4)} currency={currency} />
        </div>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div>
            {d.counts.items} items × {1.4} labels (estimate) × <Amount value={ckb(d.project.price, 4)} currency={currency} /> ={" "}
            <Amount value={ckb(d.estimate.labels, 4)} currency={currency} />
          </div>
          <div>+ gold overhead {ckb(d.estimate.goldOverhead, 4)} + platform fee 12% {ckb(d.estimate.fee, 4)}</div>
          <div>Unspent budget is refunded over Fiber when you close the project.</div>
        </div>
        {n.state.phase !== "running" ? (
          <Notice tone="info">
            Your Fiber node pays the budget. Start it in <strong className="text-white">Your Fiber node</strong> (beside this panel, or below
            it on a phone), then come back to this button.
          </Notice>
        ) : (
          <div className="space-y-3">
            <Btn tone="primary" size="lg" onClick={() => void fundWithNode()} disabled={busy} chevron>
              {busy ? "Funding" : "Fund from my Fiber node"}
            </Btn>
            <p className="text-xs leading-relaxed text-muted-foreground" data-funding-route={covered ? "channel" : "setup"}>
              {covered ? (
                <>
                  Your {currency} channels with TaskFiber can pay <Amount value={ckb(canPay, 2)} currency={currency} />: the budget goes over them at once.
                </>
              ) : currency === "RUSD" ? (
                <>
                  Your node opens an RUSD channel to TaskFiber with the budget, then pays from it. It needs the RUSD on chain (from the{" "}
                  <a href={RUSD_FAUCET_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    Stable++ faucet
                  </a>
                  , to the address in Your Fiber node), and TaskFiber sends it about 250 testnet CKB for the channel.
                </>
              ) : (
                <>
                  Your channels with TaskFiber can pay <Amount value={ckb(canPay, 2)} />, less than the budget. TaskFiber first sends your
                  node testnet CKB and opens a channel sized to it (about a minute), then your node pays. Or open a channel from your
                  node&apos;s own CKB in Your Fiber node.
                </>
              )}
            </p>
          </div>
        )}
        {setup && setup.step === "need-funds" && <Notice tone="warn">{setup.detail}</Notice>}
        {setup && setup.step !== "ready" && setup.step !== "error" && setup.step !== "need-funds" && (
          <p className="text-xs text-muted-foreground">
            <Spinner className="mr-2 align-middle" />
            {setup.detail ?? setup.step}
          </p>
        )}
        {setup?.step === "error" && <Notice tone="error">{setup.detail}</Notice>}
        <details className="group border-t border-white/10 pt-3">
          <summary className="-my-3 flex min-h-11 cursor-pointer items-center text-xs text-muted-foreground hover:text-red-300">Pay from another Fiber node instead</summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Any Fiber node with a route to TaskFiber&apos;s node can pay this invoice. It is valid for one hour; the project goes live
              once it is paid.
            </p>
            {invoice ? (
              <div className="space-y-3">
                <Qr value={invoice.invoice} size={180} />
                <CopyValue value={invoice.invoice} display={short(invoice.invoice, 18, 10)} />
              </div>
            ) : (
              <Btn size="sm" onClick={() => void getInvoice().catch((e) => toast.error(errorText(e)))}>
                Show invoice
              </Btn>
            )}
          </div>
        </details>
      </div>
    </Panel>
  );
}

/**
 * Top-up: a platform invoice for the amount. Paid from the browser node: over its channel when that still has room,
 * otherwise after a channel sized to the top-up (grant, then the platform's channel, ref "topup:<fundingId>").
 * Or from any other Fiber node, with the invoice shown.
 */
export function TopUpPanel({ projectId, currency, onChange }: { projectId: string; currency: Currency; onChange: () => void }) {
  const n = useFiberNode();
  const [amount, setAmount] = useState("10");
  const [funding, setFunding] = useState<{ id: string; invoice: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const progress = funding ? n.setup[`requester:topup:${funding.id}`] : undefined;
  const topUp = async () => {
    setBusy(true);
    try {
      const r = await api<{ funding: { id: string; invoice: string } }>(`/api/projects/${projectId}/funding`, { body: { amount } });
      setFunding(r.funding);
      if (n.state.phase !== "running") return;
      let paid = await n.pay(r.funding.invoice);
      if (!paid.ok) {
        // The channel from the first funding is spent: set up one sized to this top-up, then pay again.
        const ready = await n.ensureSetup("requester", `topup:${r.funding.id}`);
        paid = ready ? await n.pay(r.funding.invoice) : { ok: false, error: "the channel for the top-up is not ready" };
      }
      if (paid.ok) {
        toast.success(`Topped up ${amount} ${currency} over Fiber.`);
        setFunding(null);
        onChange();
      } else toast.error(`Payment failed: ${paid.error}. You can pay the invoice from another Fiber node.`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel label="Top up">
      <div className="flex gap-2">
        <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        <Btn onClick={() => void topUp()} disabled={busy}>
          {busy ? "Working" : currency === "CKB" ? <>Add <CkbMark /></> : <>Add {currency}</>}
        </Btn>
      </div>
      {progress && progress.step !== "ready" && (
        <p className="mt-3 text-xs text-muted-foreground">
          <Spinner className="mr-2 align-middle" />
          {progress.detail ?? progress.step}
        </p>
      )}
      {funding && (
        <div className="mt-3 space-y-1">
          <Eyebrow tone="muted">Invoice (any Fiber node)</Eyebrow>
          <CopyValue value={funding.invoice} display={short(funding.invoice, 14, 8)} />
        </div>
      )}
    </Panel>
  );
}
