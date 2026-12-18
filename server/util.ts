import { createHash, randomBytes } from "node:crypto";
import type { AppContext } from "./context";

/** A random id with a readable prefix: "prj_3f9k2m…". 80 bits, base32 (lowercase, no padding). */
export function newId(prefix: string): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const bytes = randomBytes(10);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return `${prefix}_${out}`;
}

export const sha256Hex = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");

/** An error the API answers with its status and a sentence for the user. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, "not_found", `${what} not found.`);
export const forbidden = (message = "You cannot do that.") => new AppError(403, "forbidden", message);
export const conflict = (code: string, message: string) => new AppError(409, code, message);
export const badRequest = (message: string) => new AppError(400, "bad_request", message);

export type Level = "info" | "warn" | "error";

/**
 * Structured log: one JSON line on stdout and one row in `events` (the admin view and the dashboards read them).
 * Never log secrets: invoices and payment hashes are fine, keys and preimages of unpaid invoices are not.
 */
export function logEvent(
  ctx: Pick<AppContext, "db" | "now">,
  level: Level,
  kind: string,
  fields: { projectId?: string | null; accountId?: string | null; ref?: string | null; data?: Record<string, unknown> } = {},
): void {
  const at = ctx.now();
  const data = fields.data ? JSON.stringify(fields.data, bigintJson) : null;
  ctx.db
    .prepare("INSERT INTO events (at, level, kind, project_id, account_id, ref, data) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(at, level, kind, fields.projectId ?? null, fields.accountId ?? null, fields.ref ?? null, data);
  if (process.env.TASKFIBER_QUIET_LOGS !== "1") {
    const line = JSON.stringify({ t: new Date(at).toISOString(), level, kind, ...fields, data: fields.data }, bigintJson);
    if (level === "error") console.error(line);
    else console.log(line);
  }
}

/** The message of anything thrown: an Error's message, otherwise its string form. */
export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** JSON.stringify replacer: bigints as decimal strings. */
export const bigintJson = (_key: string, value: unknown): unknown => (typeof value === "bigint" ? value.toString() : value);
