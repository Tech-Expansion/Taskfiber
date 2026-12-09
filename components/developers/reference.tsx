"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Eyebrow } from "~/components/app/kit";
import { CodeBlock } from "./code-block";


const STEPS = (origin: string): { title: string; body: ReactNode; code: string; label?: string }[] => [
  {
    title: "Make a key",
    body: "Create one above and keep it with your code, like a password.",
    code: `export TF=${origin}\nexport TF_KEY=tfk_your_key`,
  },
  {
    title: "Create a project",
    body: "Items, labels and the price per label. Give at least 12 items a gold answer (workers are tested on them); a suggestion on a real item lets workers confirm or correct your model.",
    code: `curl -s $TF/api/projects -H "Authorization: Bearer $TF_KEY" \\
  -H "content-type: application/json" -d '{
  "title": "Review sentiment",
  "taskType": "text",
  "labelSet": ["positive", "negative", "neutral"],
  "instructions": "Pick the sentiment of the review.",
  "priceCkb": "0.5",
  "items": [
    { "payload": { "text": "Arrived broken.", "context": "Kettle" }, "goldAnswer": "negative" },
    { "payload": { "text": "Does the job, nothing more." }, "suggestion": "neutral" }
  ]
}'`,
  },
  {
    title: "Register your Fiber node",
    body: "The fnn node you pay from and get refunds to.",
    code: `curl -s $TF/api/node -H "Authorization: Bearer $TF_KEY" \\
  -H "content-type: application/json" \\
  -d '{"nodeId": "02…your node_info pubkey", "kind": "external"}'`,
  },
  {
    title: "Get a channel",
    body: "TaskFiber's node opens it and yours accepts with your share (at least 150 CKB, plus about 62 on chain). Ready in about a minute.",
    code: `curl -s -X POST $TF/api/node/channel -H "Authorization: Bearer $TF_KEY" \\
  -H "content-type: application/json" \\
  -d '{"purpose": "requester", "ref": "own:mylab0001", "shareCkb": 300}'
# answers temporaryChannelId and peerShare; then on your node:
curl -s http://127.0.0.1:8227 -H "content-type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "accept_channel",
  "params": [{ "temporary_channel_id": "0x…", "funding_amount": "0x6fc23ac00" }]
}'
curl -s "$TF/api/node/setup?purpose=requester&ref=own:mylab0001" -H "Authorization: Bearer $TF_KEY"`,
  },
  {
    title: "Fund it",
    body: "Ask for an invoice for the budget and pay it from your node. The project goes live when it arrives.",
    code: `INVOICE=$(curl -s -X POST $TF/api/projects/$PROJECT/funding \\
  -H "Authorization: Bearer $TF_KEY" -H "content-type: application/json" -d '{}' \\
  | jq -r .funding.invoice)

curl -s http://127.0.0.1:8227 -H "content-type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "send_payment",
  "params": [{ "invoice": "'$INVOICE'" }]
}'`,
  },
  {
    title: "Collect results",
    body: "Results are released once their workers are paid: wait for results.released, then download.",
    code: `curl -s "$TF/api/projects/$PROJECT/results?format=csv" -H "Authorization: Bearer $TF_KEY"`,
  },
  {
    title: "Close and get the rest back",
    body: "Closing stops new batches. On refund.invoice_requested, attach an invoice from your node for that amount.",
    code: `curl -s -X POST $TF/api/projects/$PROJECT/close -H "Authorization: Bearer $TF_KEY"
curl -s $TF/api/invoice-requests -H "Authorization: Bearer $TF_KEY"
# new_invoice on your node for the amount, then:
curl -s $TF/api/transfers/$TRANSFER/invoice -H "Authorization: Bearer $TF_KEY" \\
  -H "content-type: application/json" -d '{"invoice": "fibt…"}'`,
  },
];

const ENDPOINTS: [string, string, string][] = [
  ["GET", "/api/projects", "Your projects, with their escrow"],
  ["POST", "/api/projects", "Create a project"],
  ["GET", "/api/projects/{id}", "Its dashboard: counts, escrow, workers, recent events"],
  ["POST", "/api/projects/{id}/funding", "An invoice for the budget, or { amountCkb } to top up"],
  ["GET", "/api/projects/{id}/results", "Released results; ?format=csv, ?full=1 for every label"],
  ["POST", "/api/items/{id}/review", "Pick the label of an item the workers disagreed on"],
  ["POST", "/api/projects/{id}/close", "Stop new batches; the unspent budget is refunded"],
  ["GET  POST", "/api/node", "Your Fiber node: { nodeId, kind: \"external\" }"],
  ["POST", "/api/node/channel", "TaskFiber opens a channel to your node: { purpose: \"requester\", ref: \"own:…\", shareCkb }"],
  ["GET", "/api/node/setup", "That channel's state: ?purpose=requester&ref=own:…"],
  ["GET", "/api/invoice-requests", "Refunds waiting for an invoice from your node"],
  ["POST", "/api/transfers/{id}/invoice", "Attach your node's invoice: { invoice }"],
  ["GET", "/api/platform", "TaskFiber's node id and network (no key needed)"],
];

const EVENTS: [string, string, string][] = [
  ["project.funded", "A funding or top-up payment arrived", "amount, paymentHash"],
  ["results.released", "Workers were paid, or closing delivered the labels still waiting for another worker", "released, items, needsReview"],
  ["item.needs_review", "The workers disagreed on an item: pick its label", "itemId"],
  ["refund.invoice_requested", "Closing: the unspent budget waits for your invoice", "transferId, amount"],
  ["refund.paid", "The refund reached your node", "transferId, amount, paymentHash"],
  ["project.closed", "Everything is settled", "—"],
  ["webhook.test", "You pressed Send test event", "message"],
];

const VERIFY = `import { createHmac, timingSafeEqual } from "node:crypto";

// body: the raw request body (a string)
// header: the TaskFiber-Signature header
export function verify(body, header, secret) {
  const sig = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const age = Math.abs(Date.now() / 1000 - Number(sig.t));
  if (!sig.v1 || age > 300) return false; // missing, or over 5 min old
  const want = createHmac("sha256", secret)
    .update(\`\${sig.t}.\${body}\`)
    .digest("hex");
  return sig.v1.length === want.length &&
    timingSafeEqual(Buffer.from(sig.v1), Buffer.from(want));
}`;

const ENVELOPE = `POST /your/endpoint
TaskFiber-Event: results.released
TaskFiber-Delivery: whd_…
TaskFiber-Signature: t=1796380800,v1=5f1c…

{
  "id": "whd_…",
  "type": "results.released",
  "createdAt": "2026-12-04T10:00:00.000Z",
  "projectId": "prj_…",
  "data": { "released": 18, "items": 60, "needsReview": 1 }
}`;

/** A collapsible section of the guide: its title always shown, its body on demand. */
function Fold({ id, title, summary, children, open = false }: { id: string; title: string; summary: string; children: ReactNode; open?: boolean }) {
  return (
    <details id={id} open={open} className="group glass scroll-mt-24 rounded-2xl">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4">
        <span>
          <span className="block text-base font-semibold text-white">{title}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{summary}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-5 border-t border-white/10 px-5 py-5">{children}</div>
    </details>
  );
}

const cell = "border-b border-white/10 py-3 pr-4 align-top";

/**
 * The API guide: the quick start as numbered steps that open to their code,
 * then the endpoint list, the webhook (settings, events, signatures) and the limits, each folded until asked for. The
 * long form is docs/API.md in the repository. `webhook`: the account's webhook settings, when signed in.
 */
export function Reference({ origin, webhook }: { origin: string; webhook?: ReactNode }) {
  return (
    <div className="space-y-4">
      <section id="quickstart" className="scroll-mt-24 space-y-3">
        <Eyebrow tone="muted">Quick start: from script to refund</Eyebrow>
        <ol className="space-y-2">
          {STEPS(origin).map((s, i) => (
            <li key={s.title}>
              <details open={i === 0} className="group glass rounded-2xl">
                <summary className="flex cursor-pointer list-none items-start gap-4 px-5 py-4">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-white/25 text-xs font-semibold text-white tabular">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-white">{s.title}</span>
                    <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{s.body}</span>
                  </span>
                  <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="px-5 pb-5">
                  <CodeBlock code={s.code} label={s.label} />
                </div>
              </details>
            </li>
          ))}
        </ol>
      </section>

      <Fold id="endpoints" title="Endpoints" summary="JSON over HTTPS with your key as a Bearer token. Amounts in shannons (1 CKB = 100,000,000).">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Errors come as <code className="font-mono text-white/85">{"{ error: { code, message } }"}</code> with the HTTP status. CKB testnet only.
        </p>
        <div className="overflow-x-auto rounded-xl border border-white/10" tabIndex={0} role="region" aria-label="Endpoints">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <tbody>
              {ENDPOINTS.map(([m, p, what]) => (
                <tr key={`${m} ${p}`}>
                  <td className={`${cell} whitespace-nowrap pl-4 font-mono text-xs text-red-300`}>{m}</td>
                  <td className={`${cell} whitespace-nowrap font-mono text-xs text-white`}>{p}</td>
                  <td className={`${cell} text-xs text-muted-foreground`}>{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>

      <Fold id="webhooks" title="Webhooks" summary="We POST signed JSON to your URL when something happens to your projects.">
        {webhook}
        <p className="text-xs leading-relaxed text-muted-foreground">
          Answer with any 2xx within 5 seconds, or we try again after 30 s, 2 min, 10 min, 1 h and 6 h. An event can arrive twice: skip a{" "}
          <code className="font-mono text-white/85">TaskFiber-Delivery</code> id you have seen.
        </p>
        <div className="overflow-x-auto rounded-xl border border-white/10" tabIndex={0} role="region" aria-label="Webhook events">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <tbody>
              {EVENTS.map(([type, when, data]) => (
                <tr key={type}>
                  <td className={`${cell} whitespace-nowrap pl-4 font-mono text-xs text-white`}>{type}</td>
                  <td className={`${cell} text-xs text-muted-foreground`}>{when}</td>
                  <td className={`${cell} font-mono text-xs text-white/75`}>{data}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <CodeBlock code={ENVELOPE} label="an event" />
          <div className="space-y-2">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Check <code className="font-mono text-white/85">TaskFiber-Signature</code> on the raw body before you trust it, and refuse old times:
            </p>
            <CodeBlock code={VERIFY} label="node" />
          </div>
        </div>
      </Fold>

      <p className="px-1 pt-2 text-xs leading-relaxed text-muted-foreground">
        Limits: 5 active keys and one webhook per account, up to 5,000 items per project. Your fnn node needs a channel TaskFiber&apos;s node can
        reach (tested with fnn v0.10.1).
      </p>
    </div>
  );
}
