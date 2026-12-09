/**
 * The API reference as data: one entry per endpoint, grouped like the sidebar, each with its parameters, an example
 * request and an example answer. The page (api-reference.tsx) lays it out after the big API references (Stripe, Resend;
 * studied 2026-12-09): a sidebar of groups with method badges, then per endpoint a description and a
 * parameter list beside a code panel (cURL / Node.js / Python) and its response. The long form is docs/API.md; the
 * request and answer shapes follow the route handlers in app/api.
 */

export type Method = "GET" | "POST" | "PUT" | "DELETE";

export interface Param {
  name: string;
  type: string;
  required?: boolean;
  description: string;
  /** Fields of an object, or of each element of an array: shown folded, as "Show child parameters". */
  children?: Param[];
}

export interface Endpoint {
  id: string;
  title: string;
  method: Method;
  path: string;
  summary: string;
  pathParams?: Param[];
  query?: Param[];
  body?: Param[];
  /** The example request: the path with sample ids and query, and the JSON body. */
  example: { path: string; body?: unknown; multipart?: { field: string; file: string } };
  response: unknown;
  /** Short facts under the parameters. */
  notes?: string[];
  /** One more sample after the response, e.g. the fnn RPC call that goes with it. */
  extra?: { label: string; code: string };
  /** No API key needed. */
  public?: boolean;
}

export interface Group {
  id: string;
  title: string;
  endpoints: Endpoint[];
}

const PRJ = "prj_8x2kq4m1v9ta";

export const GROUPS: Group[] = [
  {
    id: "projects",
    title: "Projects",
    endpoints: [
      {
        id: "create-project",
        title: "Create a project",
        method: "POST",
        path: "/api/projects",
        summary: "Items to label, the labels, and the price per label. The project waits for funding until you fund it.",
        body: [
          { name: "title", type: "string", required: true, description: "Shown to workers. Up to 200 characters." },
          { name: "taskType", type: "string", required: true, description: "text, pairwise or image." },
          { name: "instructions", type: "string", required: true, description: "What workers should do." },
          { name: "priceCkb", type: "string", required: true, description: "CKB per label, as a decimal string, e.g. \"0.5\"." },
          {
            name: "items",
            type: "array",
            required: true,
            description: "Up to 5,000 items. At least 12 with a goldAnswer: they are the hidden checks.",
            children: [
              { name: "payload", type: "object", required: true, description: "text: { text, context? } · pairwise: { prompt, responseA, responseB } · image: { image, caption? }, image from Upload images." },
              { name: "goldAnswer", type: "string", description: "The right label: makes the item a check item." },
              { name: "suggestion", type: "string", description: "Your model's guess. On every real item or none; workers confirm or correct it." },
            ],
          },
          { name: "labelSet", type: "string[]", description: "The labels (up to 20). Defaults: positive, negative, neutral (text); cat, dog, other (image). Pairwise is always A and B." },
          {
            name: "details",
            type: "object",
            description: "What workers see, and your limits.",
            children: [
              { name: "summary", type: "string", description: "One line for the project list." },
              { name: "category", type: "string", description: "ai-evaluation, image-labelling, text-labelling, content-moderation or other." },
              { name: "tags", type: "string[]", description: "Up to 20." },
              { name: "visibility", type: "string", description: "public (default) or unlisted: only its link opens it." },
              { name: "closesAt", type: "number", description: "No new work after this time (ms); then it closes and refunds." },
              { name: "maxBatchesPerWorker", type: "number", description: "A cap per worker." },
              { name: "organization, website, guidelinesUrl, contact, languages, sensitive", type: "", description: "Shown on the project page." },
            ],
          },
          {
            name: "quality",
            type: "object",
            description: "Optional thresholds.",
            children: [
              { name: "qualificationPass", type: "number", description: "Right answers needed of 10 (default 8)." },
              { name: "minAccuracy", type: "number", description: "0 to 1 (default 0.8)." },
              { name: "batchMinutes", type: "number", description: "Time to finish a batch (default 30)." },
            ],
          },
        ],
        example: {
          path: "/api/projects",
          body: {
            title: "Review sentiment",
            taskType: "text",
            labelSet: ["positive", "negative", "neutral"],
            instructions: "Pick the sentiment of the review.",
            priceCkb: "0.5",
            items: [
              { payload: { text: "Arrived broken.", context: "Kettle" }, goldAnswer: "negative" },
              { payload: { text: "Does the job, nothing more." }, suggestion: "neutral" },
            ],
          },
        },
        response: {
          project: { id: PRJ, title: "Review sentiment", taskType: "text", labelSet: ["positive", "negative", "neutral"], price: "50000000", status: "funding", createdAt: 1796380800000 },
          estimate: { expectedLabels: 84, labels: "4200000000", goldOverhead: "420000000", rewards: "4620000000", fee: "554400000", total: "5174400000" },
        },
        notes: ["estimate.total is the budget to fund, in shannons."],
      },
      {
        id: "list-projects",
        title: "List your projects",
        method: "GET",
        path: "/api/projects",
        summary: "Every project of yours, with its escrow and budget estimate.",
        example: { path: "/api/projects" },
        response: {
          projects: [
            {
              id: PRJ,
              title: "Review sentiment",
              status: "active",
              escrow: { funded: "5174400000", reserved: "0", rewards: "900000000", fees: "108000000", refunded: "0", available: "4166400000" },
              estimate: { total: "5174400000" },
            },
          ],
        },
      },
      {
        id: "get-project",
        title: "Retrieve a project",
        method: "GET",
        path: "/api/projects/{id}",
        summary: "Its dashboard: item and label counts, escrow, workers, items needing your review, recent events, refunds.",
        pathParams: [{ name: "id", type: "string", required: true, description: "The project id (prj_…)." }],
        example: { path: `/api/projects/${PRJ}` },
        response: {
          dashboard: {
            project: { id: PRJ, status: "active" },
            counts: { items: 60, gold: 40, open: 39, final: 20, needsReview: 1, released: 18, labelsValid: 41, labelsPaid: 41 },
            escrow: { funded: "5174400000", available: "4166400000" },
            workers: { qualifying: 0, active: 3, blocked: 1, failed: 0 },
            batches: { open: 1, passed: 3, failed: 1, expired: 0 },
            payouts: { paid: 3, pending: 0 },
            model: { agreed: 16, compared: 18 },
          },
          review: [],
          events: [],
          refunds: [],
        },
      },
      {
        id: "close-project",
        title: "Close a project",
        method: "POST",
        path: "/api/projects/{id}/close",
        summary: "Stops new batches. When open batches are settled, the unspent budget is refunded to your node.",
        pathParams: [{ name: "id", type: "string", required: true, description: "The project id." }],
        example: { path: `/api/projects/${PRJ}/close` },
        response: { project: { id: PRJ, status: "closing" } },
        notes: ["Then refund.invoice_requested arrives: answer it with Attach an invoice."],
      },
    ],
  },
  {
    id: "funding",
    title: "Funding",
    endpoints: [
      {
        id: "fund-project",
        title: "Fund a project",
        method: "POST",
        path: "/api/projects/{id}/funding",
        summary: "A Fiber invoice for the budget, or for a top-up. Pay it from your node; the project goes live when it arrives.",
        pathParams: [{ name: "id", type: "string", required: true, description: "The project id." }],
        body: [{ name: "amountCkb", type: "string", description: "A top-up in CKB. Leave it out to fund the budget." }],
        example: { path: `/api/projects/${PRJ}/funding`, body: {} },
        response: { funding: { id: "fnd_3d0r7w2kqe1n", invoice: "fibt51744000001p…", amount: "5174400000", expiresAt: 1796384400000, status: "open" } },
        notes: ["Valid for one hour. project.funded arrives by webhook when it is paid."],
        extra: {
          label: "pay it from your fnn node",
          code: `curl -s http://127.0.0.1:8227 -H "content-type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "send_payment",
  "params": [{ "invoice": "fibt51744000001p…" }]
}'`,
        },
      },
    ],
  },
  {
    id: "results",
    title: "Results",
    endpoints: [
      {
        id: "get-results",
        title: "Get results",
        method: "GET",
        path: "/api/projects/{id}/results",
        summary: "Released results only: an item's label is released once every worker behind it is paid.",
        pathParams: [{ name: "id", type: "string", required: true, description: "The project id." }],
        query: [
          { name: "format", type: "string", description: "csv for a CSV file." },
          { name: "full", type: "1", description: "Every worker's label too (anonymous worker-1…)." },
        ],
        example: { path: `/api/projects/${PRJ}/results` },
        response: {
          project: { id: PRJ, title: "Review sentiment", taskType: "text", labelSet: ["positive", "negative", "neutral"] },
          results: [{ itemId: "itm_q2w8", seq: 2, payload: { text: "Does the job, nothing more." }, state: "final", finalLabel: "neutral", agreement: "2/2", confidence: 0.94, suggestion: "neutral" }],
        },
        notes: ["agreement: 1 high-trust, 2/2, 2/3 tiebreak, requester review or needs review."],
      },
      {
        id: "review-item",
        title: "Review an item",
        method: "POST",
        path: "/api/items/{id}/review",
        summary: "Pick the label of an item the workers disagreed on (item.needs_review).",
        pathParams: [{ name: "id", type: "string", required: true, description: "The item id (itm_…)." }],
        body: [{ name: "label", type: "string", required: true, description: "One of the project's labels." }],
        example: { path: "/api/items/itm_q2w8/review", body: { label: "neutral" } },
        response: { ok: true },
      },
    ],
  },
  {
    id: "node",
    title: "Fiber node",
    endpoints: [
      {
        id: "register-node",
        title: "Register your node",
        method: "POST",
        path: "/api/node",
        summary: "The fnn node you pay from and take refunds into. A key can register the first node, not swap it for another.",
        body: [
          { name: "nodeId", type: "string", required: true, description: "Your node's public key (fnn node_info)." },
          { name: "kind", type: "string", required: true, description: "external." },
        ],
        example: { path: "/api/node", body: { nodeId: "02a1…your node_info pubkey", kind: "external" } },
        response: { node: { nodeId: "02a1…", kind: "external", fundingLock: null, address: null } },
      },
      {
        id: "get-node",
        title: "Retrieve your node",
        method: "GET",
        path: "/api/node",
        summary: "The node registered for your account, or null.",
        example: { path: "/api/node" },
        response: { node: { nodeId: "02a1…", kind: "external", fundingLock: null, address: null } },
      },
      {
        id: "open-channel",
        title: "Open a channel",
        method: "POST",
        path: "/api/node/channel",
        summary: "TaskFiber's node opens a channel to yours; your node accepts it with its own CKB. Connect your node to TaskFiber's first.",
        body: [
          { name: "purpose", type: "string", required: true, description: "requester." },
          { name: "ref", type: "string", required: true, description: "own: + 6 to 32 lower-case letters or digits, your name for this channel." },
          { name: "shareCkb", type: "number", required: true, description: "Whole CKB your node puts in, at least 150 (about 100 stays as reserve). It needs that plus about 62 on chain." },
        ],
        example: { path: "/api/node/channel", body: { purpose: "requester", ref: "own:mylab0001", shareCkb: 300 } },
        response: { temporaryChannelId: "0x5c1e…", peerShare: "30000000000" },
        notes: ["At most 3 such channels per node at a time."],
        extra: {
          label: "then accept it on your fnn node",
          code: `curl -s http://127.0.0.1:8227 -H "content-type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "accept_channel",
  "params": [{ "temporary_channel_id": "0x5c1e…", "funding_amount": "0x6fc23ac00" }]
}'`,
        },
      },
      {
        id: "channel-state",
        title: "Channel state",
        method: "GET",
        path: "/api/node/setup",
        summary: "Whether that channel is ready, and what your node can send over it.",
        query: [
          { name: "purpose", type: "string", required: true, description: "requester." },
          { name: "ref", type: "string", required: true, description: "The ref you opened it with." },
        ],
        example: { path: "/api/node/setup?purpose=requester&ref=own:mylab0001" },
        response: { connected: true, grantNeeded: false, grant: null, channel: { status: "ready", platformCanSend: "5000000000", nodeCanSend: "20000000000", temporaryChannelId: null } },
        notes: ["channel.status: none, requested, opening, ready. Ready about a minute after the accept."],
      },
    ],
  },
  {
    id: "refunds",
    title: "Refunds",
    endpoints: [
      {
        id: "invoice-requests",
        title: "List invoice requests",
        method: "GET",
        path: "/api/invoice-requests",
        summary: "Refunds waiting for an invoice from your node.",
        example: { path: "/api/invoice-requests" },
        response: { requests: [{ transferId: "rfd_7k2m9q", kind: "refund", amount: "4166400000", description: "TaskFiber refund rfd_7k2m9q" }] },
      },
      {
        id: "attach-invoice",
        title: "Attach an invoice",
        method: "POST",
        path: "/api/transfers/{id}/invoice",
        summary: "Your node's invoice for a refund. TaskFiber pays it at once.",
        pathParams: [{ name: "id", type: "string", required: true, description: "The transferId from the request." }],
        body: [{ name: "invoice", type: "string", required: true, description: "From fnn new_invoice: currency Fibt, exactly the amount, valid 5 minutes or more, payee your node." }],
        example: { path: "/api/transfers/rfd_7k2m9q/invoice", body: { invoice: "fibt41664000001p…" } },
        response: { transfer: { id: "rfd_7k2m9q", status: "ready", paymentHash: "0x9b3c…" } },
        notes: ["refund.paid, then project.closed, arrive by webhook."],
      },
    ],
  },
  {
    id: "other",
    title: "Files and platform",
    endpoints: [
      {
        id: "upload-images",
        title: "Upload images",
        method: "POST",
        path: "/api/uploads",
        summary: "Images for an image project: JPEG, PNG, WebP or GIF, up to 3 MB each, up to 200 at a time. Use the paths as item payloads.",
        body: [{ name: "files", type: "file[]", required: true, description: "Multipart form field, one part per image." }],
        example: { path: "/api/uploads", multipart: { field: "files", file: "cat.jpg" } },
        response: { files: [{ original: "cat.jpg", path: "/api/files/3f9c2a…e1.jpg" }] },
      },
      {
        id: "platform",
        title: "Platform node",
        method: "GET",
        path: "/api/platform",
        summary: "TaskFiber's Fiber node: its id, network and the addresses to connect to. No key needed.",
        example: { path: "/api/platform" },
        response: { nodeId: "0225e6…3588", network: "testnet", version: "0.10.1", dialAddrs: ["/dns4/taskfiber-node.texlabs.org/tcp/443/wss/p2p/Qmf9…"], payments: "fiber" },
        public: true,
      },
    ],
  },
];

export const WEBHOOK_EVENTS: [string, string, string][] = [
  ["project.funded", "A funding or top-up payment arrived", "amount, paymentHash"],
  ["results.released", "Workers were paid, so their labels are released", "released, items, needsReview"],
  ["item.needs_review", "Workers disagreed on an item: pick its label", "itemId"],
  ["refund.invoice_requested", "Closing: the unspent budget waits for your invoice", "transferId, amount"],
  ["refund.paid", "The refund reached your node", "transferId, amount, paymentHash"],
  ["project.closed", "Everything is settled", "—"],
  ["webhook.test", "You pressed Send test event", "message"],
];

export const ERRORS: [string, string][] = [
  ["400", "Bad input: the message says what"],
  ["401", "No key, or a revoked one"],
  ["403", "Not yours, or a page-only action"],
  ["404", "Not found"],
  ["409", "Not now: a step is missing (no node, not connected, not funded)"],
  ["503", "TaskFiber's Fiber node is unreachable"],
];

export const WEBHOOK_SAMPLE = `POST /your/endpoint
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

export const VERIFY_SAMPLE = `import { createHmac, timingSafeEqual } from "node:crypto";

// body: the raw request body; header: TaskFiber-Signature
export function verify(body, header, secret) {
  const sig = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const age = Math.abs(Date.now() / 1000 - Number(sig.t));
  if (!sig.v1 || age > 300) return false;
  const want = createHmac("sha256", secret).update(\`\${sig.t}.\${body}\`).digest("hex");
  return sig.v1.length === want.length &&
    timingSafeEqual(Buffer.from(sig.v1), Buffer.from(want));
}`;
