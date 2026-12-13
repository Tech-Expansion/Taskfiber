import { createHmac, randomBytes } from "node:crypto";
import net from "node:net";
import type { AppContext } from "../context";
import { all, one, run, tx } from "../db/db";
import { isPublicAddress, safePost } from "../net/safe-post";
import { currencyOf, getProject } from "./projects";
import { releaseCounts } from "./results";
import { badRequest, conflict, logEvent, newId } from "../util";

/**
 * Webhooks (docs/API.md): one endpoint per account. The engine turns event-log rows into deliveries (collectWebhookEvents,
 * after a stored cursor, so nothing is sent twice or skipped across restarts), then POSTs them signed (deliverWebhooks)
 * with retries. Only events after the webhook was set are sent.
 *
 * Three kinds of events: about the account's own projects (a requester's), about its own payouts (a worker's or an AI
 * agent's), and work.available, about anyone's project that was funded, sent only to webhooks that picked it.
 */

export const RETRY_AFTER_MS = [30_000, 120_000, 600_000, 3_600_000, 21_600_000] as const;
const TIMEOUT_MS = 5_000;
const URL_MAX = 500;
const BATCH = 10;
/** At most this many deliveries per account in one pass, so one account's long queue never starves the others. */
const PER_ACCOUNT = 2;
const USER_AGENT = "TaskFiber-Webhooks/1 (+https://taskfiber.texlabs.org/developers)";

export type WebhookEventType =
  | "project.funded"
  | "results.released"
  | "item.needs_review"
  | "refund.invoice_requested"
  | "refund.paid"
  | "project.closed"
  | "payout.invoice_requested"
  | "payout.paid"
  | "work.available"
  | "webhook.test";

/** The events a webhook can pick; webhook.test is always sent. */
export const WEBHOOK_EVENT_TYPES = [
  "project.funded",
  "results.released",
  "item.needs_review",
  "refund.invoice_requested",
  "refund.paid",
  "project.closed",
  "payout.invoice_requested",
  "payout.paid",
  "work.available",
] as const satisfies readonly WebhookEventType[];

/**
 * What a webhook that picked nothing gets: every event about the account's own projects and payments. work.available is
 * about other people's projects, so only a webhook that lists it gets it.
 */
export const DEFAULT_WEBHOOK_EVENTS: readonly WebhookEventType[] = WEBHOOK_EVENT_TYPES.filter((t) => t !== "work.available");

export interface Webhook {
  url: string;
  secret: string;
  createdAt: number;
  /** The events picked, or null for DEFAULT_WEBHOOK_EVENTS. */
  events: WebhookEventType[] | null;
}

/** What the page shows of a webhook: the secret only by its last 4 characters (it is shown in full once). */
export interface WebhookView {
  url: string;
  createdAt: number;
  secretHint: string;
  /** The events it gets: the ones picked, or the default set. */
  events: WebhookEventType[];
  /** False when it gets the default set. */
  eventsPicked: boolean;
}

/** Checks a list of event names; null (or undefined) means the default set. */
function checkEvents(events: readonly string[] | null | undefined): WebhookEventType[] | null {
  if (events === null || events === undefined) return null;
  const known = new Set<string>(WEBHOOK_EVENT_TYPES);
  const unknown = events.filter((e) => !known.has(e));
  if (unknown.length > 0) throw badRequest(`Unknown event: ${unknown.slice(0, 3).join(", ")}. Events: ${WEBHOOK_EVENT_TYPES.join(", ")}.`);
  if (events.length === 0) throw badRequest("Pick at least one event, or send null for the default set.");
  return WEBHOOK_EVENT_TYPES.filter((t) => events.includes(t));
}

const parseEvents = (raw: string | null): WebhookEventType[] | null => (raw ? (JSON.parse(raw) as WebhookEventType[]) : null);

/** Whether a webhook with these picked events gets this type. webhook.test always goes. */
const wants = (events: WebhookEventType[] | null, type: WebhookEventType): boolean =>
  type === "webhook.test" || (events ?? DEFAULT_WEBHOOK_EVENTS).includes(type);

export interface Delivery {
  id: string;
  type: WebhookEventType;
  projectId: string | null;
  payload: string;
  status: "pending" | "delivered" | "failed";
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  createdAt: number;
  deliveredAt: number | null;
}

export type PostFn = (url: string, body: string, headers: Record<string, string>) => Promise<{ status: number }>;

/** Stripe's scheme: `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`. */
export function signature(secret: string, t: number, body: string): string {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

const newSecret = () => "whsec_" + randomBytes(32).toString("base64url");

function checkUrl(ctx: AppContext, raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw badRequest("Give a full https:// URL.");
  }
  if (u.protocol !== "https:" && !(ctx.env.webhooksAllowPrivate && u.protocol === "http:")) throw badRequest("Webhooks need an https:// URL.");
  if (u.username || u.password) throw badRequest("Put no user name or password in the URL; check the signature instead.");
  // Names that resolve to private addresses are refused when sending (safe-post.ts); these are known at once.
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const literal = net.isIP(host) !== 0;
  if (!ctx.env.webhooksAllowPrivate && ((literal && !isPublicAddress(host)) || host === "localhost" || host.endsWith(".localhost"))) {
    throw badRequest("That address is on a private network, which TaskFiber cannot reach. Use a public https:// URL.");
  }
  if (u.href.length > URL_MAX) throw badRequest(`The URL is longer than ${URL_MAX} characters.`);
  return u.href;
}

/**
 * Sets (or changes) the account's webhook URL and, when `events` is given, the events it gets (null: the default set;
 * left out: unchanged). A new webhook gets a secret, answered here once, and starts after the latest event; a changed
 * URL keeps its secret, which is not answered again.
 */
export function setWebhook(
  ctx: AppContext,
  accountId: string,
  url: string,
  events?: readonly string[] | null,
): Omit<Webhook, "secret"> & { secret?: string } {
  const href = checkUrl(ctx, url);
  const picked = checkEvents(events);
  const existing = webhookOf(ctx, accountId);
  if (existing) {
    const next = events === undefined ? existing.events : picked;
    run(ctx.db, "UPDATE webhooks SET url = ?, events = ?, updated_at = ? WHERE account_id = ?", href, next ? JSON.stringify(next) : null, ctx.now(), accountId);
    logEvent(ctx, "info", "webhook.updated", { accountId });
    return { url: href, createdAt: existing.createdAt, events: next };
  }
  const hook: Webhook = { url: href, secret: newSecret(), createdAt: ctx.now(), events: picked };
  const latest = one<{ id: number | null }>(ctx.db, "SELECT MAX(id) id FROM events")!.id ?? 0;
  run(
    ctx.db,
    "INSERT INTO webhooks (account_id, url, secret, since_event_id, created_at, updated_at, events) VALUES (?, ?, ?, ?, ?, ?, ?)",
    accountId,
    href,
    hook.secret,
    latest,
    hook.createdAt,
    hook.createdAt,
    picked ? JSON.stringify(picked) : null,
  );
  logEvent(ctx, "info", "webhook.created", { accountId });
  return hook;
}

export function webhookOf(ctx: AppContext, accountId: string): Webhook | null {
  const r = one<{ url: string; secret: string; created_at: number; events: string | null }>(
    ctx.db,
    "SELECT url, secret, created_at, events FROM webhooks WHERE account_id = ?",
    accountId,
  );
  return r ? { url: r.url, secret: r.secret, createdAt: r.created_at, events: parseEvents(r.events) } : null;
}

export function webhookView(ctx: AppContext, accountId: string): WebhookView | null {
  const hook = webhookOf(ctx, accountId);
  return hook
    ? { url: hook.url, createdAt: hook.createdAt, secretHint: hook.secret.slice(-4), events: [...(hook.events ?? DEFAULT_WEBHOOK_EVENTS)], eventsPicked: hook.events !== null }
    : null;
}

export function rotateSecret(ctx: AppContext, accountId: string): Webhook {
  const hook = webhookOf(ctx, accountId);
  if (!hook) throw badRequest("Set a webhook URL first.");
  const secret = newSecret();
  run(ctx.db, "UPDATE webhooks SET secret = ?, updated_at = ? WHERE account_id = ?", secret, ctx.now(), accountId);
  logEvent(ctx, "info", "webhook.secret_rotated", { accountId });
  return { ...hook, secret };
}

export function deleteWebhook(ctx: AppContext, accountId: string): void {
  run(ctx.db, "DELETE FROM webhooks WHERE account_id = ?", accountId);
  // Nothing queued for the old URL may go to a URL set later.
  run(ctx.db, "UPDATE webhook_deliveries SET status = 'failed', last_error = 'webhook removed' WHERE account_id = ? AND status = 'pending'", accountId);
  logEvent(ctx, "info", "webhook.deleted", { accountId });
}

/**
 * Queues one delivery. An event with an amount or a price about a project also says the project's currency ("CKB" or
 * "RUSD"): amounts are base units of it, 8 decimals either way.
 */
function queue(ctx: AppContext, accountId: string, dedupe: string, type: WebhookEventType, projectId: string | null, data: Record<string, unknown>): void {
  if (projectId && !("currency" in data) && ("amount" in data || "price" in data)) data = { ...data, currency: currencyOf(ctx, projectId) };
  const id = newId("whd");
  const payload = JSON.stringify({ id, type, createdAt: new Date(ctx.now()).toISOString(), projectId, data });
  run(
    ctx.db,
    "INSERT OR IGNORE INTO webhook_deliveries (id, account_id, dedupe, type, project_id, payload, status, attempts, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)",
    id,
    accountId,
    dedupe,
    type,
    projectId,
    payload,
    ctx.now(),
    ctx.now(),
  );
}

export function queueTestEvent(ctx: AppContext, accountId: string): void {
  if (!webhookOf(ctx, accountId)) throw badRequest("Set a webhook URL first.");
  // One test at a time: refused while one is not yet tried; one that failed and waits to retry is replaced, so an
  // endpoint just fixed can be tested at once.
  tx(ctx.db, () => {
    if (one(ctx.db, "SELECT 1 FROM webhook_deliveries WHERE account_id = ? AND type = 'webhook.test' AND status = 'pending' AND attempts = 0", accountId)) {
      throw conflict("test_pending", "A test event is already on its way. Wait for it before sending another.");
    }
    run(
      ctx.db,
      "UPDATE webhook_deliveries SET status = 'failed', last_error = 'replaced by a new test event' WHERE account_id = ? AND type = 'webhook.test' AND status = 'pending'",
      accountId,
    );
    queue(ctx, accountId, `test:${newId("tst")}`, "webhook.test", null, { message: "TaskFiber can reach your endpoint." });
  });
}

/** Event-log kinds about a requester's projects that become webhook events, and the data each carries (event data, the ref). */
const MAPPED: Record<string, (ref: string | null, data: Record<string, unknown>) => [WebhookEventType, Record<string, unknown>]> = {
  "funding.paid": (_ref, d) => ["project.funded", { amount: d.amount, paymentHash: d.paymentHash }],
  "item.needs_review": (ref) => ["item.needs_review", { itemId: ref }],
  "refund.created": (ref, d) => ["refund.invoice_requested", { transferId: ref, amount: d.amount }],
  "refund.paid": (ref, d) => ["refund.paid", { transferId: ref, amount: d.amount, paymentHash: d.paymentHash }],
  "project.closed": () => ["project.closed", {}],
};
/** A refund whose invoice expired waits for a new one: the requester is asked again. */
const REFUND_AGAIN = "refund.invoice_expired";
/**
 * A paid payout, or a closing project settling the items still waiting for a worker, releases results: one
 * `results.released` per project per run, with the counts at that moment.
 */
const RELEASING = new Set(["payout.paid", "items.settled"]);
/** Event-log kinds about the account's own payouts (event.account_id is the worker). */
const PAYOUT_KINDS: Record<string, WebhookEventType> = {
  "payout.created": "payout.invoice_requested",
  "payout.invoice_expired": "payout.invoice_requested",
  "payout.paid": "payout.paid",
};
const WINDOW = 1_000;

/** One transaction: the deliveries and the cursor move together, so a crash between them cannot skip or repeat events. */
export function collectWebhookEvents(ctx: AppContext): void {
  tx(ctx.db, () => collect(ctx));
}

const transferData = (ctx: AppContext, id: string | null): Record<string, unknown> => {
  const t = id ? one<{ amount: string; batch_id: string | null }>(ctx.db, "SELECT amount, batch_id FROM transfers WHERE id = ?", id) : undefined;
  return { transferId: id, amount: t?.amount ?? null, ...(t?.batch_id ? { batchId: t.batch_id } : {}) };
};

const inList = (n: number) => Array.from({ length: n }, () => "?").join(",");

function collect(ctx: AppContext): void {
  const cursor = one<{ last_event_id: number }>(ctx.db, "SELECT last_event_id FROM webhook_cursor WHERE id = 1")?.last_event_id ?? 0;
  const upTo = one<{ id: number | null }>(ctx.db, "SELECT MAX(id) id FROM (SELECT id FROM events WHERE id > ? ORDER BY id LIMIT ?)", cursor, WINDOW)!.id;
  if (upTo === null) return;

  // 1. The requester's projects.
  const kinds = [...Object.keys(MAPPED), REFUND_AGAIN, ...RELEASING];
  const rows = all<{ id: number; kind: string; project_id: string; ref: string | null; data: string | null; account_id: string; events: string | null }>(
    ctx.db,
    `SELECT e.id, e.kind, e.project_id, e.ref, e.data, w.account_id, w.events FROM events e
     JOIN projects p ON p.id = e.project_id
     JOIN webhooks w ON w.account_id = p.requester_id AND w.since_event_id < e.id
     WHERE e.id > ? AND e.id <= ? AND e.kind IN (${inList(kinds.length)}) ORDER BY e.id`,
    cursor,
    upTo,
    ...kinds,
  );
  const released = new Map<string, { accountId: string; lastId: number; events: WebhookEventType[] | null }>();
  for (const r of rows) {
    const events = parseEvents(r.events);
    if (RELEASING.has(r.kind)) {
      released.set(r.project_id, { accountId: r.account_id, lastId: r.id, events });
      continue;
    }
    const [type, data] =
      r.kind === REFUND_AGAIN
        ? (["refund.invoice_requested", transferData(ctx, r.ref)] as const)
        : MAPPED[r.kind]!(r.ref, r.data ? (JSON.parse(r.data) as Record<string, unknown>) : {});
    if (wants(events, type)) queue(ctx, r.account_id, `evt:${r.id}`, type, r.project_id, data);
  }
  for (const [projectId, { accountId, lastId, events }] of released) {
    if (wants(events, "results.released")) queue(ctx, accountId, `results:${projectId}:${lastId}`, "results.released", projectId, releaseCounts(ctx, projectId));
  }

  // 2. The account's own payouts: a worker's, or an AI agent's.
  const payoutKinds = Object.keys(PAYOUT_KINDS);
  const payouts = all<{ id: number; kind: string; project_id: string | null; ref: string | null; data: string | null; account_id: string; events: string | null }>(
    ctx.db,
    `SELECT e.id, e.kind, e.project_id, e.ref, e.data, w.account_id, w.events FROM events e
     JOIN webhooks w ON w.account_id = e.account_id AND w.since_event_id < e.id
     WHERE e.id > ? AND e.id <= ? AND e.kind IN (${inList(payoutKinds.length)}) ORDER BY e.id`,
    cursor,
    upTo,
    ...payoutKinds,
  );
  for (const r of payouts) {
    const type = PAYOUT_KINDS[r.kind]!;
    if (!wants(parseEvents(r.events), type)) continue;
    const data = transferData(ctx, r.ref);
    if (type === "payout.paid") data.paymentHash = r.data ? ((JSON.parse(r.data) as Record<string, unknown>).paymentHash ?? null) : null;
    queue(ctx, r.account_id, `pay:${r.id}`, type, r.project_id, data);
  }

  // 3. work.available: a public project was funded (or topped up) and has items left, for every webhook that picked it,
  // except its requester's.
  const funded = all<{ id: number; project_id: string }>(
    ctx.db,
    "SELECT id, project_id FROM events WHERE id > ? AND id <= ? AND kind = 'funding.paid' AND project_id IS NOT NULL ORDER BY id",
    cursor,
    upTo,
  );
  if (funded.length > 0) {
    const hooks = all<{ account_id: string; since_event_id: number; events: string | null }>(ctx.db, "SELECT account_id, since_event_id, events FROM webhooks WHERE events LIKE '%work.available%'").filter(
      (h) => wants(parseEvents(h.events), "work.available"),
    );
    for (const f of hooks.length > 0 ? funded : []) {
      const data = workData(ctx, f.project_id);
      if (!data) continue;
      for (const h of hooks) {
        if (h.since_event_id >= f.id || h.account_id === data.requesterId) continue;
        queue(ctx, h.account_id, `work:${f.id}:${h.account_id}`, "work.available", f.project_id, data.payload);
      }
    }
  }
  run(ctx.db, "INSERT INTO webhook_cursor (id, last_event_id) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET last_event_id = excluded.last_event_id", upTo);
}

/** What work.available says about a project, or null when it is not open to everyone or has nothing left to label. */
function workData(ctx: AppContext, projectId: string): { requesterId: string; payload: Record<string, unknown> } | null {
  const p = getProject(ctx, projectId);
  if (p.status !== "active" || p.details.visibility !== "public") return null;
  const itemsLeft = one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM items WHERE project_id = ? AND is_gold = 0 AND state = 'open'", projectId)!.n;
  if (itemsLeft === 0) return null;
  return {
    requesterId: p.requesterId,
    payload: { title: p.title, taskType: p.taskType, labelSet: p.labelSet, price: p.price.toString(), itemsLeft, batchSize: p.settings.batchSize },
  };
}

interface DeliveryRow {
  id: string;
  account_id: string;
  type: WebhookEventType;
  project_id: string | null;
  payload: string;
  status: Delivery["status"];
  attempts: number;
  last_status: number | null;
  last_error: string | null;
  created_at: number;
  delivered_at: number | null;
}

const toDelivery = (r: DeliveryRow): Delivery => ({
  id: r.id,
  type: r.type,
  projectId: r.project_id,
  payload: r.payload,
  status: r.status,
  attempts: r.attempts,
  lastStatus: r.last_status,
  lastError: r.last_error,
  createdAt: r.created_at,
  deliveredAt: r.delivered_at,
});

export function recentDeliveries(ctx: AppContext, accountId: string, limit = 20): Delivery[] {
  return all<DeliveryRow>(ctx.db, "SELECT * FROM webhook_deliveries WHERE account_id = ? ORDER BY rowid DESC LIMIT ?", accountId, limit).map(toDelivery);
}

const defaultPost = (ctx: AppContext): PostFn => (url, body, headers) => safePost(url, body, headers, { allowPrivate: ctx.env.webhooksAllowPrivate, timeoutMs: TIMEOUT_MS });

/**
 * Sends the deliveries that are due (at most 10 at a time, 2 per account, in parallel), and schedules retries. A
 * delivery's row changes only while it is still pending: one removed with its webhook mid-attempt stays failed.
 */
export async function deliverWebhooks(ctx: AppContext, post: PostFn = defaultPost(ctx)): Promise<void> {
  const due = all<DeliveryRow>(
    ctx.db,
    `SELECT * FROM (
       SELECT d.*, ROW_NUMBER() OVER (PARTITION BY account_id ORDER BY next_attempt_at, rowid) AS nth
       FROM webhook_deliveries d WHERE status = 'pending' AND next_attempt_at <= ?
     ) WHERE nth <= ? ORDER BY next_attempt_at LIMIT ?`,
    ctx.now(),
    PER_ACCOUNT,
    BATCH,
  );
  await Promise.allSettled(
    due.map(async (d) => {
      const hook = webhookOf(ctx, d.account_id);
      if (!hook) {
        run(ctx.db, "UPDATE webhook_deliveries SET status = 'failed', last_error = 'webhook removed' WHERE id = ? AND status = 'pending'", d.id);
        return;
      }
      const t = Math.floor(ctx.now() / 1000);
      const headers = {
        "content-type": "application/json",
        "user-agent": USER_AGENT,
        "TaskFiber-Event": d.type,
        "TaskFiber-Delivery": d.id,
        "TaskFiber-Signature": signature(hook.secret, t, d.payload),
      };
      let status: number | null = null;
      let error: string | null = null;
      try {
        status = (await post(hook.url, d.payload, headers)).status;
        if (status < 200 || status > 299) error = `HTTP ${status}`;
      } catch (e) {
        error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
      }
      const attempts = d.attempts + 1;
      if (!error) {
        run(
          ctx.db,
          "UPDATE webhook_deliveries SET status = 'delivered', attempts = ?, last_status = ?, last_error = NULL, delivered_at = ? WHERE id = ? AND status = 'pending'",
          attempts,
          status,
          ctx.now(),
          d.id,
        );
        return;
      }
      const giveUp = attempts > RETRY_AFTER_MS.length;
      const changed = run(
        ctx.db,
        "UPDATE webhook_deliveries SET status = ?, attempts = ?, last_status = ?, last_error = ?, next_attempt_at = ? WHERE id = ? AND status = 'pending'",
        giveUp ? "failed" : "pending",
        attempts,
        status,
        error,
        giveUp ? ctx.now() : ctx.now() + RETRY_AFTER_MS[attempts - 1]!,
        d.id,
      );
      if (giveUp && changed) logEvent(ctx, "warn", "webhook.failed", { accountId: d.account_id, ref: d.id, data: { type: d.type, error } });
    }),
  );
}

let delivering = false;

/** The engine's job: collect, then send in the background, so a slow endpoint never holds up payouts. */
export function webhookJob(ctx: AppContext): void {
  collectWebhookEvents(ctx);
  if (delivering) return;
  delivering = true;
  void deliverWebhooks(ctx)
    .catch((e) => logEvent(ctx, "error", "webhook.deliver_error", { data: { error: e instanceof Error ? e.message : String(e) } }))
    .finally(() => {
      delivering = false;
    });
}
