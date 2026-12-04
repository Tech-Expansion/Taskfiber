import { describe, expect, it } from "vitest";
import { accountForToken, createAccount } from "~/server/services/accounts";
import { API_KEYS_MAX, createApiKey, listApiKeys, revokeApiKey } from "~/server/services/api-keys";
import { sha256Hex } from "~/server/util";
import { world } from "./helpers";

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
});
