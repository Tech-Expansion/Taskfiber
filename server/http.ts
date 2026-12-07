import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import type { ZodType } from "zod";
import { getApp, type AppContext } from "./context";
import { demoRequesterId } from "./demo";
import { accountForToken, type Account } from "./services/accounts";
import { isApiKey } from "./services/api-keys";
import { AppError, bigintJson, logEvent } from "./util";

/** Route handler helpers: errors as JSON, bigints as strings, the session cookie, same-origin POSTs, the admin token. */

export const SESSION_COOKIE = "tf_session";
export const ADMIN_COOKIE = "tf_admin";

export function json(data: unknown, init?: ResponseInit): NextResponse {
  return new NextResponse(JSON.stringify(data, bigintJson), { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
}

type Handler<P> = (req: NextRequest, ctx: { app: AppContext; params: P }) => Promise<Response> | Response;

/**
 * Wraps a route handler: same-origin check and the demo requester's read-only rule on writes, AppError → its status and
 * message, anything else → 500 with a generic message (the details go to the log).
 */
export function route<P = Record<string, string>>(handler: Handler<P>) {
  return async (req: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    const app = getApp();
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        assertSameOrigin(req);
        await assertNotDemo(app, req);
      }
      return await handler(req, { app, params: await context.params });
    } catch (error) {
      if (error instanceof AppError) return json({ error: { code: error.code, message: error.message } }, { status: error.status });
      const message = error instanceof Error ? error.message : String(error);
      logEvent(app, "error", "http.error", { data: { path: req.nextUrl.pathname, method: req.method, error: message } });
      return json({ error: { code: "internal", message: "Something went wrong on our side. Try again in a moment." } }, { status: 500 });
    }
  };
}

/** Browsers send Origin on POST: it must be this site (CSRF guard; the session cookie is also SameSite=Lax). */
function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients (the simulator, curl) send none and carry their own cookie
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AppError(403, "bad_origin", "This request did not come from TaskFiber.");
  }
  if (!host || originHost !== host) throw new AppError(403, "bad_origin", "This request did not come from TaskFiber.");
}

/**
 * The only writes the demo requester's session may make: starting an account of one's own, signing out, or signing in
 * to the operator view (its own token, nothing to do with the demo account).
 */
const DEMO_WRITABLE_PATHS = new Set(["/api/session", "/api/admin/session"]);

export function demoMayWrite(pathname: string): boolean {
  return DEMO_WRITABLE_PATHS.has(pathname);
}

/**
 * Every visitor of /api/demo/login shares the seeded demo requester, so its session cannot change anything: nobody can
 * close the demo projects, top them up, resolve their reviews or swap their node for the next visitor. The seed and
 * the simulator work on the services directly, not through HTTP.
 */
async function assertNotDemo(app: AppContext, req: NextRequest): Promise<void> {
  const demoId = demoRequesterId();
  if (!demoId || demoMayWrite(req.nextUrl.pathname)) return;
  const account = await currentAccount(app, req);
  if (account?.id === demoId)
    throw new AppError(403, "demo_read_only", "The demo requester is shared by every visitor, so it is read-only. Exit (top right), then start your own project.");
}

/**
 * The largest JSON body the API reads: a project of 5,000 text items fits. Larger bodies are refused while they arrive,
 * before any parsing, so a huge request cannot exhaust memory (zod 3 validates whole arrays before their max length).
 */
export const MAX_JSON_BYTES = 16 * 1024 * 1024;

export async function readJson(req: Request, maxBytes = MAX_JSON_BYTES): Promise<unknown> {
  const limit = maxBytes >= 1024 * 1024 ? `${maxBytes / 1024 / 1024} MB` : `${maxBytes} bytes`;
  const tooLarge = () => new AppError(413, "too_large", `The request body is larger than ${limit}.`);
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  for (;;) {
    const next = reader ? await reader.read() : { done: true as const, value: undefined };
    if (next.done) break;
    size += next.value.byteLength;
    if (size > maxBytes) {
      await reader!.cancel();
      throw tooLarge();
    }
    chunks.push(next.value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AppError(400, "bad_request", "The request body must be JSON.");
  }
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  const raw = await readJson(req);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError(400, "bad_request", issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "Invalid request.");
  }
  return parsed.data;
}

export async function sessionToken(req?: NextRequest): Promise<string | undefined> {
  const header = req?.headers.get("authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function currentAccount(app: AppContext, req?: NextRequest): Promise<Account | null> {
  return accountForToken(app, await sessionToken(req));
}

export async function requireAccount(app: AppContext, req?: NextRequest): Promise<Account> {
  const account = await currentAccount(app, req);
  if (!account) throw new AppError(401, "no_session", "Start a session first.");
  return account;
}

/**
 * The account of a session (cookie, or the session token as Bearer), never of an API key: keys and the webhook are
 * managed by a person, so a leaked key cannot mint more keys or move the webhook.
 */
export async function requireSessionAccount(app: AppContext, req?: NextRequest): Promise<Account> {
  const token = await sessionToken(req);
  if (token && isApiKey(token)) throw new AppError(403, "session_only", "Manage API keys and webhooks from the developer page, signed in, not with an API key.");
  return requireAccount(app, req);
}

/** True when the request is made with an API key rather than a session (for the checks a key gets on money routes). */
export async function viaApiKey(req?: NextRequest): Promise<boolean> {
  return isApiKey((await sessionToken(req)) ?? "");
}

export function sessionCookie(token: string, maxAgeMs: number) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: Math.floor(maxAgeMs / 1000),
  };
}

const sameSecret = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The admin pages and API need ADMIN_TOKEN, as the tf_admin cookie or a Bearer header. No token configured: no admin. */
export async function requireAdmin(app: AppContext, req?: NextRequest): Promise<void> {
  const expected = app.env.adminToken;
  if (!expected) throw new AppError(403, "admin_disabled", "The admin view is off: set ADMIN_TOKEN.");
  const given = req?.headers.get("x-admin-token") ?? (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!given || !sameSecret(given, expected)) throw new AppError(401, "admin_only", "Admin token required.");
}

export async function isAdmin(app: AppContext): Promise<boolean> {
  try {
    await requireAdmin(app);
    return true;
  } catch {
    return false;
  }
}
