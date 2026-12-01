import { z } from "zod";
import { body, json, route, sessionCookie, sessionToken, currentAccount, SESSION_COOKIE } from "~/server/http";
import { demoRequesterId } from "~/server/demo";
import { createAccount, endSession, SESSION_TTL_MS } from "~/server/services/accounts";

export const dynamic = "force-dynamic";

/** The visitor's account, or null, and whether it is the shared, read-only demo requester. */
export const GET = route(async (req, { app }) => {
  const account = await currentAccount(app, req);
  return json({ account, demo: account !== null && account.id === demoRequesterId() });
});

/** Starts a session with a new account: a display name, nothing else (auth-light, docs/PRD.md R1). */
export const POST = route(async (req, { app }) => {
  const { name } = await body(req, z.object({ name: z.string().min(1).max(80) }));
  const { account, token } = createAccount(app, name);
  const res = json({ account, token });
  res.cookies.set(sessionCookie(token, SESSION_TTL_MS));
  return res;
});

export const DELETE = route(async (req, { app }) => {
  const token = await sessionToken(req);
  if (token) endSession(app, token);
  const res = json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
