import { randomBytes } from "node:crypto";
import type { LockScript } from "../chain/chain";
import type { AppContext } from "../context";
import { one, run, tx } from "../db/db";
import { badRequest, forbidden, logEvent, newId, sha256Hex } from "../util";
import { accountIdForApiKey, isApiKey } from "./api-keys";

/**
 * Auth-light accounts (docs/PRD.md R1/W1): a display name, no email, no password. The session is a random 32-byte token
 * in an httpOnly cookie; only its SHA-256 is stored. Losing the cookie loses the account; this is a testnet demo, and
 * the money lives in the visitor's own Fiber node, not in the account.
 */

export const SESSION_TTL_MS = 30 * 24 * 3_600_000;
const NAME_MAX = 40;

export interface Account {
  id: string;
  name: string;
  isBot: boolean;
  createdAt: number;
}

export interface NodeRecord {
  accountId: string;
  nodeId: string;
  kind: "browser" | "external";
  fundingLock: LockScript | null;
  address: string | null;
}

export function createAccount(ctx: AppContext, name: string, opts: { bot?: boolean } = {}): { account: Account; token: string } {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
  if (!clean) throw badRequest("Choose a display name.");
  const token = randomBytes(32).toString("base64url");
  const account: Account = { id: newId("acc"), name: clean, isBot: opts.bot === true, createdAt: ctx.now() };
  tx(ctx.db, () => {
    run(ctx.db, "INSERT INTO accounts (id, name, is_bot, created_at) VALUES (?, ?, ?, ?)", account.id, account.name, account.isBot ? 1 : 0, account.createdAt);
    run(ctx.db, "INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)", sha256Hex(token), account.id, ctx.now(), ctx.now() + SESSION_TTL_MS);
  });
  logEvent(ctx, "info", "account.created", { accountId: account.id, data: { bot: account.isBot } });
  return { account, token };
}

/** A new session token for an existing account (the seed's demo logins). */
export function newSession(ctx: AppContext, accountId: string): string {
  const token = randomBytes(32).toString("base64url");
  run(ctx.db, "INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)", sha256Hex(token), accountId, ctx.now(), ctx.now() + SESSION_TTL_MS);
  return token;
}

/** The account behind a session token or an API key (`tfk_…`, sent as a Bearer token). */
export function accountForToken(ctx: AppContext, token: string | undefined | null): Account | null {
  if (!token) return null;
  if (isApiKey(token)) {
    const id = accountIdForApiKey(ctx, token);
    return id ? getAccount(ctx, id) : null;
  }
  const row = one<{ id: string; name: string; is_bot: number; created_at: number; expires_at: number }>(
    ctx.db,
    "SELECT a.id, a.name, a.is_bot, a.created_at, s.expires_at FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?",
    sha256Hex(token),
  );
  if (!row || row.expires_at < ctx.now()) return null;
  return { id: row.id, name: row.name, isBot: row.is_bot === 1, createdAt: row.created_at };
}

export function endSession(ctx: AppContext, token: string): void {
  run(ctx.db, "DELETE FROM sessions WHERE token_hash = ?", sha256Hex(token));
}

export function getAccount(ctx: AppContext, id: string): Account | null {
  const row = one<{ id: string; name: string; is_bot: number; created_at: number }>(ctx.db, "SELECT * FROM accounts WHERE id = ?", id);
  return row ? { id: row.id, name: row.name, isBot: row.is_bot === 1, createdAt: row.created_at } : null;
}

const NODE_ID = /^(0x)?0[23][0-9a-fA-F]{64}$/;
const HEX = /^0x[0-9a-fA-F]*$/;

/** Node ids are compared as lowercase hex without 0x, as CKBolt's adapter writes them. */
export const normalizeNodeId = (id: string): string => id.trim().replace(/^0x/i, "").toLowerCase();

/**
 * Registers (or replaces) the account's Fiber node. A browser node sends its funding lock (node_info
 * default_funding_lock_script), from which the platform derives the CKB address it sends grants to.
 *
 * With an API key (`viaApiKey`), only a first node or the same node: refunds and payouts go to the registered node, so
 * a leaked key must not be able to point them at another one.
 */
export async function registerNode(
  ctx: AppContext,
  accountId: string,
  input: { nodeId: string; kind: "browser" | "external"; fundingLock?: LockScript | null },
  opts: { viaApiKey?: boolean } = {},
): Promise<NodeRecord> {
  if (!NODE_ID.test(input.nodeId.trim())) throw badRequest("That is not a Fiber node id (a compressed public key).");
  const nodeId = normalizeNodeId(input.nodeId);
  // A browser node registers itself from the site's pages; a key registering one would make it eligible for grants.
  if (opts.viaApiKey && input.kind === "browser") throw forbidden("A browser node registers itself from the site. With an API key, register an fnn node (kind external).");
  const current = opts.viaApiKey ? nodeOf(ctx, accountId) : null;
  if (current && current.nodeId !== nodeId) throw forbidden("Change your Fiber node from a signed-in session, not with an API key.");
  let fundingLock: LockScript | null = null;
  let address: string | null = null;
  if (input.fundingLock) {
    const l = input.fundingLock;
    if (!HEX.test(l.codeHash) || l.codeHash.length !== 66 || !HEX.test(l.args) || !["type", "data", "data1", "data2"].includes(l.hashType)) {
      throw badRequest("The node's funding lock is not a valid CKB script.");
    }
    fundingLock = { codeHash: l.codeHash.toLowerCase(), hashType: l.hashType, args: l.args.toLowerCase() };
    address = await ctx.chain.addressOf(fundingLock);
  }
  const now = ctx.now();
  run(
    ctx.db,
    `INSERT INTO nodes (account_id, node_id, kind, funding_lock, address, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET node_id = excluded.node_id, kind = excluded.kind, funding_lock = excluded.funding_lock,
       address = excluded.address, updated_at = excluded.updated_at`,
    accountId,
    nodeId,
    input.kind,
    fundingLock ? JSON.stringify(fundingLock) : null,
    address,
    now,
    now,
  );
  logEvent(ctx, "info", "node.registered", { accountId, data: { nodeId, kind: input.kind } });
  return { accountId, nodeId, kind: input.kind, fundingLock, address };
}

export function nodeOf(ctx: AppContext, accountId: string): NodeRecord | null {
  const row = one<{ account_id: string; node_id: string; kind: "browser" | "external"; funding_lock: string | null; address: string | null }>(
    ctx.db,
    "SELECT * FROM nodes WHERE account_id = ?",
    accountId,
  );
  if (!row) return null;
  return {
    accountId: row.account_id,
    nodeId: row.node_id,
    kind: row.kind,
    fundingLock: row.funding_lock ? (JSON.parse(row.funding_lock) as LockScript) : null,
    address: row.address,
  };
}
