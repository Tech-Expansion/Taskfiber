import { randomBytes } from "node:crypto";
import type { AppContext } from "../context";
import { all, one, run } from "../db/db";
import { badRequest, logEvent, newId, notFound, sha256Hex } from "../util";

/**
 * API keys for requesters' backends (docs/API.md): `tfk_` + 32 random bytes, sent as `Authorization: Bearer <key>`. A
 * key acts as its account on every route a session can use. It is shown once; only its SHA-256 is stored, with its
 * first characters for display.
 */

export const API_KEYS_MAX = 5;
const PREFIX = "tfk_";
const NAME_MAX = 60;
const TOUCH_EVERY_MS = 60_000;

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

interface Row {
  id: string;
  account_id: string;
  name: string;
  prefix: string;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
}

const toRecord = (r: Row): ApiKeyRecord => ({ id: r.id, name: r.name, prefix: r.prefix, createdAt: r.created_at, lastUsedAt: r.last_used_at, revokedAt: r.revoked_at });

export const isApiKey = (token: string): boolean => token.startsWith(PREFIX);

export function createApiKey(ctx: AppContext, accountId: string, name: string): { key: string; record: ApiKeyRecord } {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || "API key";
  const active = one<{ n: number }>(ctx.db, "SELECT COUNT(*) n FROM api_keys WHERE account_id = ? AND revoked_at IS NULL", accountId)!.n;
  if (active >= API_KEYS_MAX) throw badRequest(`An account has at most ${API_KEYS_MAX} active keys. Revoke one first.`);
  const key = PREFIX + randomBytes(32).toString("base64url");
  const row: Row = { id: newId("key"), account_id: accountId, name: clean, prefix: key.slice(0, 10), created_at: ctx.now(), last_used_at: null, revoked_at: null };
  run(
    ctx.db,
    "INSERT INTO api_keys (id, account_id, name, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    row.id,
    accountId,
    row.name,
    row.prefix,
    sha256Hex(key),
    row.created_at,
  );
  logEvent(ctx, "info", "api_key.created", { accountId, ref: row.id });
  return { key, record: toRecord(row) };
}

export function listApiKeys(ctx: AppContext, accountId: string): ApiKeyRecord[] {
  return all<Row>(ctx.db, "SELECT * FROM api_keys WHERE account_id = ? ORDER BY created_at DESC", accountId).map(toRecord);
}

export function revokeApiKey(ctx: AppContext, accountId: string, id: string): ApiKeyRecord {
  const row = one<Row>(ctx.db, "SELECT * FROM api_keys WHERE id = ? AND account_id = ?", id, accountId);
  if (!row) throw notFound("API key");
  if (row.revoked_at === null) {
    row.revoked_at = ctx.now();
    run(ctx.db, "UPDATE api_keys SET revoked_at = ? WHERE id = ?", row.revoked_at, id);
    logEvent(ctx, "info", "api_key.revoked", { accountId, ref: id });
  }
  return toRecord(row);
}

/** The account of an active key, or null. Records the use at most once a minute (no write on every request). */
export function accountIdForApiKey(ctx: AppContext, key: string): string | null {
  const row = one<Row>(ctx.db, "SELECT * FROM api_keys WHERE token_hash = ?", sha256Hex(key));
  if (!row || row.revoked_at !== null) return null;
  if (row.last_used_at === null || ctx.now() - row.last_used_at >= TOUCH_EVERY_MS) {
    run(ctx.db, "UPDATE api_keys SET last_used_at = ? WHERE id = ?", ctx.now(), row.id);
  }
  return row.account_id;
}
