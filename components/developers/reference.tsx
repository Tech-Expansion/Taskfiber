"use client";

import type { ReactNode } from "react";
import { Display, Eyebrow } from "~/components/app/kit";
import { CodeBlock } from "./code-block";

/** The public API reference (the long form is docs/API.md in the repository). */

const STEPS = (origin: string): { title: string; body: ReactNode; code: string; label?: string }[] => [
  {
    title: "Make a key",
    body: "Create one above, then keep it with your code, as you would a password.",
    code: `export TF=${origin}\nexport TF_KEY=tfk_your_key`,
  },
  {
    title: "Create a project",
    body: (
      <>
        Items, labels and the price per label in CKB. Mark at least 12 items with a gold answer: workers are tested and checked on them.
        Add a <code className="font-mono text-white/85">suggestion</code> (your model&apos;s guess) to every real item, and workers confirm or
        correct it.
      </>
    ),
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
    body: "The fnn node you pay from and get refunds to. It needs a channel to TaskFiber's node (its id is in /api/platform) with enough to send.",
    code: `curl -s $TF/api/node -H "Authorization: Bearer $TF_KEY" \\
  -H "content-type: application/json" \\
  -d '{"nodeId": "02…your node_info pubkey", "kind": "external"}'`,
  },
  {
    title: "Get a channel",
    body: "TaskFiber's node opens it; your node accepts with the share you chose (whole CKB, at least 150, about 100 of it stays as the channel's reserve) and needs that plus about 62 CKB on chain. Ready when the funding confirms (about a minute).",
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
    body: "Ask for an invoice for the budget, and pay it from your node. The project goes live when the payment arrives.",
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
    body: "A result is released when the workers behind it are paid. Wait for results.released, then download.",
    code: `curl -s "$TF/api/projects/$PROJECT/results?format=csv" -H "Authorization: Bearer $TF_KEY"`,
  },
  {
    title: "Close and get the rest back",
    body: "Closing stops new batches. When refund.invoice_requested arrives, make an invoice for that amount on your node and attach it.",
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

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-5">
      <Display as="h2" className="text-2xl md:text-3xl">
        {title}
      </Display>
      {children}
    </section>
  );
}

const cell = "border-b border-white/10 py-3 pr-4 align-top";

export function Reference({ origin }: { origin: string }) {
  return (
    <div className="space-y-16">
      <Section id="quickstart" title="From script to refund">
        <ol className="space-y-10">
          {STEPS(origin).map((s, i) => (
            <li key={s.title} className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-8">
              <div className="flex gap-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-red-400/60 font-display text-xs text-red-300 tabular">{i + 1}</span>
                <div>
                  <h3 className="font-sans font-semibold text-base uppercase tracking-wide text-white">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
                </div>
              </div>
              <CodeBlock code={s.code} label={s.label} />
            </li>
          ))}
        </ol>
      </Section>

      <Section id="endpoints" title="Endpoints">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          JSON over HTTPS, with your key as <code className="font-mono text-white/85">Authorization: Bearer</code>. Amounts are strings of
          shannons (1 CKB = 100,000,000). Errors come as <code className="font-mono text-white/85">{"{ error: { code, message } }"}</code> with
          the HTTP status. CKB testnet only.
        </p>
        <div className="overflow-x-auto rounded-xl border border-white/10" tabIndex={0} role="region" aria-label="Endpoints">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs text-white/60">
              <tr>
                <th className="border-b border-white/10 py-3 pl-4 pr-4 font-normal">Method</th>
                <th className="border-b border-white/10 py-3 pr-4 font-normal">Path</th>
                <th className="border-b border-white/10 py-3 pr-4 font-normal">What it does</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINTS.map(([m, p, what]) => (
                <tr key={`${m} ${p}`}>
                  <td className={`${cell} whitespace-nowrap pl-4 font-mono text-xs text-red-300`}>{m}</td>
                  <td className={`${cell} whitespace-nowrap font-mono text-xs text-white`}>{p}</td>
                  <td className={`${cell} text-muted-foreground`}>{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="webhooks" title="Webhook events">
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <p>
              Each event is a POST of the JSON on the right. Answer with any 2xx within 5 seconds. If not, we try again after 30 seconds,
              2 minutes, 10 minutes, 1 hour and 6 hours, then stop.
            </p>
            <p>
              An event can arrive twice (a retry after a slow answer): skip a <code className="font-mono text-white/85">TaskFiber-Delivery</code>{" "}
              id you have seen. Check the signature before you trust the body.
            </p>
          </div>
          <CodeBlock code={ENVELOPE} label="http" />
        </div>
        <div className="overflow-x-auto rounded-xl border border-white/10" tabIndex={0} role="region" aria-label="Webhook events">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs text-white/60">
              <tr>
                <th className="border-b border-white/10 py-3 pl-4 pr-4 font-normal">Event</th>
                <th className="border-b border-white/10 py-3 pr-4 font-normal">When</th>
                <th className="border-b border-white/10 py-3 pr-4 font-normal">data</th>
              </tr>
            </thead>
            <tbody>
              {EVENTS.map(([type, when, data]) => (
                <tr key={type}>
                  <td className={`${cell} whitespace-nowrap pl-4 font-mono text-xs text-white`}>{type}</td>
                  <td className={`${cell} text-muted-foreground`}>{when}</td>
                  <td className={`${cell} font-mono text-xs text-white/75`}>{data}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="signatures" title="Check a signature">
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <p>
              <code className="font-mono text-white/85">TaskFiber-Signature</code> holds a time and an HMAC-SHA256 of{" "}
              <code className="font-mono text-white/85">&lt;time&gt;.&lt;raw body&gt;</code>, keyed with your webhook&apos;s signing secret.
              Compute it on the raw body, before any JSON parsing.
            </p>
            <p>Refuse old times, so a recorded request cannot be replayed later.</p>
          </div>
          <CodeBlock code={VERIFY} label="node" />
        </div>
      </Section>

      <div className="border-t border-white/10 pt-6">
        <Eyebrow tone="muted">Limits</Eyebrow>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Five active keys and one webhook per account. Up to 5,000 items per project. Paying from an fnn node outside TaskFiber&apos;s network
          needs a channel your node can reach; we tested it with fnn v0.10.1 next to TaskFiber&apos;s own node.
        </p>
      </div>
    </div>
  );
}
