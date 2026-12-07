import { createHmac, randomBytes } from "node:crypto";
import net from "node:net";
import type { AppContext } from "../context";
import { all, one, run, tx } from "../db/db";
import { isPublicAddress, safePost } from "../net/safe-post";
import { releaseCounts } from "./results";
import { badRequest, conflict, logEvent, newId } from "../util";

/**
 * Webhooks (docs/API.md): one endpoint per account. The engine turns event-log rows about the account's projects into
 * deliveries (collectWebhookEvents, after a stored cursor, so nothing is sent twice or skipped across restarts), then
 * POSTs them signed (deliverWebhooks) with retries. Only events after the webhook was set are sent.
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
  | "webhook.test";

export interface Webhook {
  url: string;
  secret: string;
  createdAt: number;
}

/** What the page shows of a webhook: the secret only by its last 4 characters (it is shown in full once). */
export interface WebhookView {
  url: string;
  createdAt: number;
  secretHint: string;
}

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
 * Sets (or changes) the account's webhook URL. A new webhook gets a secret, answered here once, and starts after the
 * latest event; a changed URL keeps its secret, which is not answered again.
 */
export function setWebhook(ctx: AppContext, accountId: string, url: string): Omit<Webhook, "secret"> & { secret?: string } {
  const href = checkUrl(ctx, url);
  const existing = webhookOf(ctx, accountId);
  if (existing) {
    run(ctx.db, "UPDATE webhooks SET url = ?, updated_at = ? WHERE account_id = ?", href, ctx.now(), accountId);
    logEvent(ctx, "info", "webhook.updated", { accountId });
    return { url: href, createdAt: existing.createdAt };
  }
  const hook: Webhook = { url: href, secret: newSecret(), createdAt: ctx.now() };
  const latest = one<{ id: number | null }>(ctx.db, "SELECT MAX(id) id FROM events")!.id ?? 0;
  run(
    ctx.db,
    "INSERT INTO webhooks (account_id, url, secret, since_event_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    accountId,
    href,
    hook.secret,
    latest,
    hook.createdAt,
    hook.createdAt,
  );
  logEvent(ctx, "info", "webhook.created", { accountId });
  return hook;
}

export function webhookOf(ctx: AppContext, accountId: string): Webhook | null {
  const r = one<{ url: string; secret: string; created_at: number }>(ctx.db, "SELECT url, secret, created_at FROM webhooks WHERE account_id = ?", accountId);
  return r ? { url: r.url, secret: r.secret, createdAt: r.created_at } : null;
}

export function webhookView(ctx: AppContext, accountId: string): WebhookView | null {
  const hook = webhookOf(ctx, accountId);
  return hook ? { url: hook.url, createdAt: hook.createdAt, secretHint: hook.secret.slice(-4) } : null;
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

function queue(ctx: AppContext, accountId: string, dedupe: string, type: WebhookEventType, projectId: string | null, data: Record<string, unknown>): void {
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

/** Event-log kinds that become webhook events, and the data each carries (event data, the ref). */
const MAPPED: Record<string, (ref: string | null, data: Record<string, unknown>) => [WebhookEventType, Record<string, unknown>]> = {
  "funding.paid": (_ref, d) => ["project.funded", { amount: d.amount, paymentHash: d.paymentHash }],
  "item.needs_review": (ref) => ["item.needs_review", { itemId: ref }],
  "refund.created": (ref, d) => ["refund.invoice_requested", { transferId: ref, amount: d.amount }],
  "refund.paid": (ref, d) => ["refund.paid", { transferId: ref, amount: d.amount, paymentHash: d.paymentHash }],
  "project.closed": () => ["project.closed", {}],
};
/**
 * A paid payout, or a closing project settling the items still waiting for a worker, releases results: one
 * `results.released` per project per run, with the counts at that moment.
 */
const RELEASING = new Set(["payout.paid", "items.settled"]);
const WINDOW = 1_000;

/** One transaction: the deliveries and the cursor move together, so a crash between them cannot skip or repeat events. */
export function collectWebhookEvents(ctx: AppContext): void {
  tx(ctx.db, () => collect(ctx));
}

function collect(ctx: AppContext): void {
  const cursor = one<{ last_event_id: number }>(ctx.db, "SELECT last_event_id FROM webhook_cursor WHERE id = 1")?.last_event_id ?? 0;
  const upTo = one<{ id: number | null }>(ctx.db, "SELECT MAX(id) id FROM (SELECT id FROM events WHERE id > ? ORDER BY id LIMIT ?)", cursor, WINDOW)!.id;
  if (upTo === null) return;
  const kinds = [...Object.keys(MAPPED), ...RELEASING];
  const rows = all<{ id: number; kind: string; project_id: string; ref: string | null; data: string | null; account_id: string }>(
    ctx.db,
    `SELECT e.id, e.kind, e.project_id, e.ref, e.data, w.account_id FROM events e
     JOIN projects p ON p.id = e.project_id
     JOIN webhooks w ON w.account_id = p.requester_id AND w.since_event_id < e.id
     WHERE e.id > ? AND e.id <= ? AND e.kind IN (${kinds.map(() => "?").join(",")}) ORDER BY e.id`,
    cursor,
    upTo,
    ...kinds,
  );
  const released = new Map<string, { accountId: string; lastId: number }>();
  for (const r of rows) {
    if (RELEASING.has(r.kind)) {
      released.set(r.project_id, { accountId: r.account_id, lastId: r.id });
      continue;
    }
    const [type, data] = MAPPED[r.kind]!(r.ref, r.data ? (JSON.parse(r.data) as Record<string, unknown>) : {});
    queue(ctx, r.account_id, `evt:${r.id}`, type, r.project_id, data);
  }
  for (const [projectId, { accountId, lastId }] of released) queue(ctx, accountId, `results:${projectId}:${lastId}`, "results.released", projectId, releaseCounts(ctx, projectId));
  run(ctx.db, "INSERT INTO webhook_cursor (id, last_event_id) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET last_event_id = excluded.last_event_id", upTo);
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
