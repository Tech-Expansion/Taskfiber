import { describe, expect, it } from "vitest";
import { accountForToken, createAccount, nodeOf, registerNode } from "~/server/services/accounts";
import { API_KEYS_MAX, createApiKey, listApiKeys, revokeApiKey } from "~/server/services/api-keys";
import { sha256Hex } from "~/server/util";
import { attachInvoice, invoiceRequests } from "~/server/services/transfers";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { connectedWorker, goldOf, requesterWithProject, world } from "./helpers";

describe("API keys", () => {
  it("authenticates as its account, and only its hash is stored", () => {
    const w = world();
    const { account } = createAccount(w.ctx, "Lab");
    const { key, record } = createApiKey(w.ctx, account.id, "CI");
    expect(key).toMatch(/^tfk_[A-Za-z0-9_-]{43}$/);
    expect(record).toMatchObject({ name: "CI", prefix: key.slice(0, 10), revokedAt: null });
    expect(accountForToken(w.ctx, key)?.id).toBe(account.id);
    const row = w.ctx.db.prepare("SELECT * FROM api_keys WHERE id = ?").get(record.id) as Record<string, unknown>;
    expect(row.token_hash).toBe(sha256Hex(key));
    expect(JSON.stringify(row)).not.toContain(key);
  });

  it("stops working once revoked, and lists without the key", () => {
    const w = world();
    const { account } = createAccount(w.ctx, "Lab");
    const { key, record } = createApiKey(w.ctx, account.id, "Old");
    revokeApiKey(w.ctx, account.id, record.id);
    expect(accountForToken(w.ctx, key)).toBeNull();
    const [listed] = listApiKeys(w.ctx, account.id);
    expect(listed!.revokedAt).not.toBeNull();
    expect(JSON.stringify(listed)).not.toContain(key);
  });

  it("refuses a sixth active key, and another account's revoke", () => {
    const w = world();
    const { account } = createAccount(w.ctx, "Lab");
    const { account: other } = createAccount(w.ctx, "Other");
    const made = Array.from({ length: API_KEYS_MAX }, (_, i) => createApiKey(w.ctx, account.id, `k${i}`));
    expect(() => createApiKey(w.ctx, account.id, "one more")).toThrow(/at most 5/);
    expect(() => revokeApiKey(w.ctx, other.id, made[0]!.record.id)).toThrow(/not found/i);
    expect(accountForToken(w.ctx, made[0]!.key)?.id).toBe(account.id);
    revokeApiKey(w.ctx, account.id, made[0]!.record.id);
    expect(() => createApiKey(w.ctx, account.id, "replacement")).not.toThrow();
  });

  it("records when a key was last used, at most once a minute", () => {
    const w = world();
    const { account } = createAccount(w.ctx, "Lab");
    const { key, record } = createApiKey(w.ctx, account.id, "CI");
    const used = () => (w.ctx.db.prepare("SELECT last_used_at FROM api_keys WHERE id = ?").get(record.id) as { last_used_at: number | null }).last_used_at;
    accountForToken(w.ctx, key);
    const first = used();
    expect(first).toBe(w.ctx.now());
    w.advance(30_000);
    accountForToken(w.ctx, key);
    expect(used()).toBe(first);
    w.advance(31_000);
    accountForToken(w.ctx, key);
    expect(used()).toBe(w.ctx.now());
  });

  it("cannot move the account's Fiber node elsewhere once one is set (a session can)", async () => {
    const w = world();
    const { account, nodeId } = await connectedWorker(w, "Ann");
    const other = "03" + "ab".repeat(32);
    await expect(registerNode(w.ctx, account.id, { nodeId: other, kind: "external" }, { viaApiKey: true })).rejects.toThrow(/signed-in session/);
    expect(nodeOf(w.ctx, account.id)?.nodeId).toBe(nodeId);
    await expect(registerNode(w.ctx, account.id, { nodeId, kind: "external" }, { viaApiKey: true })).resolves.toMatchObject({ nodeId });
    const { account: fresh } = createAccount(w.ctx, "New");
    await expect(registerNode(w.ctx, fresh.id, { nodeId: other, kind: "external" }, { viaApiKey: true })).resolves.toMatchObject({ nodeId: other });
    await expect(registerNode(w.ctx, account.id, { nodeId: other, kind: "external" })).resolves.toMatchObject({ nodeId: other });
  });

  it("attaches only an invoice that names the registered node as its payee", async () => {
    const w = world();
    const { project } = requesterWithProject(w);
    w.ctx.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(project.id);
    w.ctx.db.prepare("INSERT INTO ledger (project_id, kind, amount, ref, created_at) VALUES (?, 'funding', ?, 'f', 0)").run(project.id, (1000n * 100_000_000n).toString());
    const { account, nodeId } = await connectedWorker(w, "Ann");
    const q = startQualification(w.ctx, account.id, project.id);
    submitQualification(w.ctx, account.id, project.id, Object.fromEntries(q.items.map((i) => [i.id, goldOf(w, i.id)!])));
    const batch = requestBatch(w.ctx, account.id, project.id);
    submitBatch(w.ctx, account.id, batch.id, batch.items.map((i) => ({ itemId: i.id, value: goldOf(w, i.id) ?? "A", ms: 4_000 })));
    const [r] = invoiceRequests(w.ctx, account.id);
    const unnamed = w.payments.payeeInvoice(nodeId, r!.amount, 3_600_000, false);
    await expect(attachInvoice(w.ctx, account.id, r!.transferId, unnamed, { viaApiKey: true })).rejects.toThrow(/name its payee/);
    await expect(attachInvoice(w.ctx, account.id, r!.transferId, w.payments.payeeInvoice(nodeId, r!.amount), { viaApiKey: true })).resolves.toMatchObject({ status: "ready" });
  });
});
