import type { AppContext } from "../context";
import { all, one, run, tx } from "../db/db";
import { AppError, badRequest, conflict, forbidden, logEvent, notFound, sha256Hex } from "../util";
import { nodeOf } from "./accounts";
import { ledgerWrite } from "./projects";

/**
 * Outgoing Fiber payments: a payout per passed batch and a refund per closed project. Each one waits for an invoice from
 * the payee's own node (the worker's or requester's browser node, or their fnn), is checked against the platform node's
 * parse_invoice, then paid by the engine (jobs.ts, sendTransfers) with send_payment.
 */

export type TransferStatus = "awaiting_invoice" | "ready" | "sending" | "paid" | "failed";

export interface Transfer {
  id: string;
  kind: "payout" | "refund";
  projectId: string;
  accountId: string;
  batchId: string | null;
  amount: bigint;
  fee: bigint;
  status: TransferStatus;
  invoice: string | null;
  invoiceExpiresAt: number | null;
  paymentHash: string | null;
  preimage: string | null;
  routingFee: bigint | null;
  attempts: number;
  nextAttemptAt: number | null;
  lastError: string | null;
  createdAt: number;
  paidAt: number | null;
}

interface TransferRow {
  id: string;
  kind: "payout" | "refund";
  project_id: string;
  account_id: string;
  batch_id: string | null;
  amount: string;
  fee: string;
  status: TransferStatus;
  invoice: string | null;
  invoice_expires_at: number | null;
  payment_hash: string | null;
  preimage: string | null;
  routing_fee: string | null;
  attempts: number;
  next_attempt_at: number | null;
  last_error: string | null;
  created_at: number;
  paid_at: number | null;
}

export const toTransfer = (r: TransferRow): Transfer => ({
  id: r.id,
  kind: r.kind,
  projectId: r.project_id,
  accountId: r.account_id,
  batchId: r.batch_id,
  amount: BigInt(r.amount),
  fee: BigInt(r.fee),
  status: r.status,
  invoice: r.invoice,
  invoiceExpiresAt: r.invoice_expires_at,
  paymentHash: r.payment_hash,
  preimage: r.preimage,
  routingFee: r.routing_fee === null ? null : BigInt(r.routing_fee),
  attempts: r.attempts,
  nextAttemptAt: r.next_attempt_at,
  lastError: r.last_error,
  createdAt: r.created_at,
  paidAt: r.paid_at,
});

export function getTransfer(ctx: AppContext, id: string): Transfer {
  const row = one<TransferRow>(ctx.db, "SELECT * FROM transfers WHERE id = ?", id);
  if (!row) throw notFound("Payment");
  return toTransfer(row);
}

export function transfersOf(ctx: AppContext, filter: { accountId?: string; projectId?: string; status?: TransferStatus[]; limit?: number }): Transfer[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.accountId) {
    where.push("account_id = ?");
    params.push(filter.accountId);
  }
  if (filter.projectId) {
    where.push("project_id = ?");
    params.push(filter.projectId);
  }
  if (filter.status?.length) {
    where.push(`status IN (${filter.status.map(() => "?").join(",")})`);
    params.push(...filter.status);
  }
  const sql = `SELECT * FROM transfers ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT ?`;
  return all<TransferRow>(ctx.db, sql, ...params, filter.limit ?? 500).map(toTransfer);
}

/** What the payee's node must make invoices for now: amount and the text to put in the invoice. */
export interface InvoiceRequest {
  transferId: string;
  kind: "payout" | "refund";
  amount: bigint;
  description: string;
}

export function invoiceRequests(ctx: AppContext, accountId: string): InvoiceRequest[] {
  return transfersOf(ctx, { accountId, status: ["awaiting_invoice"] }).map((t) => ({
    transferId: t.id,
    kind: t.kind,
    amount: t.amount,
    description: t.kind === "payout" ? `TaskFiber payout ${t.id}` : `TaskFiber refund ${t.id}`,
  }));
}

/** An invoice must stay valid at least this long after it reaches us, so the engine can pay it. */
export const MIN_INVOICE_VALIDITY_MS = 5 * 60_000;

/**
 * Attaches the payee's invoice to a transfer after checking it with the platform node (parse_invoice): CKB, testnet,
 * exactly the amount, payee = the account's registered node when the invoice names one, valid long enough.
 *
 * With an API key (`viaApiKey`) the invoice must name its payee (fnn invoices do by default): a leaked key must not be
 * able to send a refund or payout to an invoice from another node.
 */
export async function attachInvoice(ctx: AppContext, accountId: string, transferId: string, invoice: string, opts: { viaApiKey?: boolean } = {}): Promise<Transfer> {
  const t = getTransfer(ctx, transferId);
  if (t.accountId !== accountId) throw forbidden("This payment is not yours.");
  if (t.status !== "awaiting_invoice") {
    if (t.invoice === invoice.trim()) return t;
    throw conflict("invoice_not_wanted", "This payment does not need an invoice now.");
  }
  const node = nodeOf(ctx, accountId);
  if (!node) throw new AppError(409, "no_node", "Set up your Fiber node first.");
  const text = invoice.trim();
  let info;
  try {
    info = await ctx.payments.parseInvoice(text);
  } catch (error) {
    throw badRequest(`This is not a valid Fiber invoice: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!info.isCkb) throw badRequest("The invoice must be in CKB.");
  if (info.network !== "testnet") throw badRequest("The invoice must be for CKB testnet.");
  if (info.amount !== t.amount) throw badRequest(`The invoice must be for exactly ${t.amount} shannons.`);
  if (opts.viaApiKey && !info.payee) throw badRequest("With an API key, the invoice must name its payee (your registered node). fnn invoices do by default.");
  if (info.payee && info.payee !== node.nodeId) throw badRequest("The invoice was made by a different node than the one you registered.");
  if (info.expiresAt !== null && info.expiresAt < ctx.now() + MIN_INVOICE_VALIDITY_MS) throw badRequest("The invoice expires too soon. Make a new one.");
  const changed = tx(ctx.db, () => {
    const dup = one<{ id: string }>(ctx.db, "SELECT id FROM transfers WHERE payment_hash = ? AND id != ?", info.paymentHash, transferId);
    if (dup) throw conflict("invoice_reused", "This invoice is already used for another payment.");
    return run(
      ctx.db,
      "UPDATE transfers SET status = 'ready', invoice = ?, invoice_expires_at = ?, payment_hash = ?, next_attempt_at = ?, last_error = NULL, updated_at = ? WHERE id = ? AND status = 'awaiting_invoice'",
      text,
      info.expiresAt,
      info.paymentHash,
      ctx.now(),
      ctx.now(),
      transferId,
    );
  });
  if (changed === 0) return getTransfer(ctx, transferId);
  logEvent(ctx, "info", `${t.kind}.invoice`, { projectId: t.projectId, accountId, ref: transferId, data: { paymentHash: info.paymentHash, amount: t.amount } });
  return getTransfer(ctx, transferId);
}

/**
 * Records a successful payment: the preimage must hash to the payment hash (sha256 invoices only, which is what both
 * sides create). A payout turns its batch's reservation into reward + fee; a refund leaves the escrow. One transaction.
 */
export function markPaid(ctx: AppContext, t: Transfer, preimage: string, routingFee: bigint): void {
  if (!t.paymentHash || sha256Hex(Buffer.from(preimage, "hex")) !== t.paymentHash) {
    throw new Error(`transfer ${t.id}: the preimage does not match the payment hash`);
  }
  tx(ctx.db, () => {
    const changed = run(
      ctx.db,
      "UPDATE transfers SET status = 'paid', preimage = ?, routing_fee = ?, paid_at = ?, updated_at = ?, last_error = NULL WHERE id = ? AND status != 'paid'",
      preimage,
      routingFee.toString(),
      ctx.now(),
      ctx.now(),
      t.id,
    );
    if (changed === 0) return;
    if (t.kind === "payout") {
      const b = one<{ reserved: string }>(ctx.db, "SELECT reserved FROM batches WHERE id = ?", t.batchId);
      if (b) ledgerWrite(ctx, t.projectId, "release", BigInt(b.reserved), t.batchId!);
      ledgerWrite(ctx, t.projectId, "reward", -t.amount, t.id);
      ledgerWrite(ctx, t.projectId, "fee", -t.fee, t.id);
    } else {
      ledgerWrite(ctx, t.projectId, "refund", -t.amount, t.id);
    }
  });
  logEvent(ctx, "info", `${t.kind}.paid`, { projectId: t.projectId, accountId: t.accountId, ref: t.id, data: { amount: t.amount, paymentHash: t.paymentHash, routingFee } });
}

/** Totals for a worker's earnings meter. */
export function earnings(ctx: AppContext, accountId: string): { paid: bigint; pending: bigint; payouts: number } {
  const rows = all<{ status: TransferStatus; amount: string }>(ctx.db, "SELECT status, amount FROM transfers WHERE account_id = ? AND kind = 'payout'", accountId);
  let paid = 0n;
  let pending = 0n;
  for (const r of rows) {
    if (r.status === "paid") paid += BigInt(r.amount);
    else if (r.status !== "failed") pending += BigInt(r.amount);
  }
  return { paid, pending, payouts: rows.filter((r) => r.status === "paid").length };
}
