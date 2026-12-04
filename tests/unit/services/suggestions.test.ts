import { describe, expect, it } from "vitest";
import { createAccount } from "~/server/services/accounts";
import { createProject, type ItemInput } from "~/server/services/projects";
import { modelAgreement, releasedResults } from "~/server/services/results";
import { attachInvoice, invoiceRequests } from "~/server/services/transfers";
import { sendTransfers } from "~/server/engine/jobs";
import { requestBatch, startQualification, submitBatch, submitQualification } from "~/server/services/work";
import { workerProject } from "~/server/services/views";
import { parseItems } from "~/components/requester/items-input";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { connectedWorker, world, type TestWorld } from "./helpers";

/** Text items: 40 gold ("positive" or "negative"), `real` real items whose suggestion is "positive". */
function assistedItems(real: number, opts: { goldSuggestion?: string } = {}): ItemInput[] {
  const items: ItemInput[] = [];
  for (let i = 0; i < 40; i++) items.push({ payload: { text: `gold ${i}` }, goldAnswer: i % 2 ? "negative" : "positive", suggestion: opts.goldSuggestion ?? null });
  for (let i = 0; i < real; i++) items.push({ payload: { text: `real ${i}` }, suggestion: "positive" });
  return items;
}

function assisted(w: TestWorld, items = assistedItems(30)) {
  const { account } = createAccount(w.ctx, "Shop");
  return createProject(w.ctx, account.id, { title: "Reviews", taskType: "text", instructions: "Sentiment", price: CKB, items });
}

const stored = (w: TestWorld, projectId: string) =>
  w.ctx.db.prepare("SELECT id, is_gold, gold_answer, suggestion FROM items WHERE project_id = ? ORDER BY seq").all(projectId) as {
    id: string;
    is_gold: number;
    gold_answer: string | null;
    suggestion: string | null;
  }[];

function activate(w: TestWorld, projectId: string) {
  w.ctx.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(projectId);
  w.ctx.db.prepare("INSERT INTO ledger (project_id, kind, amount, ref, created_at) VALUES (?, 'funding', ?, 'f', 0)").run(projectId, (1000n * CKB).toString());
}

describe("model suggestions", () => {
  it("refuses a suggestion that is not one of the labels", () => {
    const w = world();
    const items = assistedItems(5);
    items[45] = { payload: { text: "x" }, suggestion: "maybe" };
    expect(() => assisted(w, items)).toThrow(/suggestion "maybe" is not one of the labels/);
  });

  it("needs a suggestion on every real item once one has it", () => {
    const w = world();
    const items = assistedItems(5);
    items[42] = { payload: { text: "no guess" } };
    expect(() => assisted(w, items)).toThrow(/every real item, or on none/);
  });

  it("gives check items the server's suggestions: wrong on half, whatever the requester sent", () => {
    const w = world();
    const p = assisted(w, assistedItems(30, { goldSuggestion: "positive" }));
    const gold = stored(w, p.id).filter((i) => i.is_gold);
    expect(gold.every((i) => i.suggestion !== null && p.labelSet.includes(i.suggestion))).toBe(true);
    expect(gold.filter((i) => i.suggestion !== i.gold_answer)).toHaveLength(20);
    const real = stored(w, p.id).filter((i) => !i.is_gold);
    expect(real.every((i) => i.suggestion === "positive")).toBe(true);
  });

  it("stores no suggestions when the requester gave none", () => {
    const w = world();
    const items = assistedItems(5).map((i) => ({ ...i, suggestion: null }));
    const p = assisted(w, items);
    expect(stored(w, p.id).every((i) => i.suggestion === null)).toBe(true);
    expect(modelAgreement(w.ctx, p.id)).toBeNull();
  });

  it("fails a worker who accepts every suggestion in the qualification test", () => {
    const w = world(7);
    const p = assisted(w);
    activate(w, p.id);
    const { account: worker } = createAccount(w.ctx, "Stamper");
    const q = startQualification(w.ctx, worker.id, p.id);
    expect(q.items.every((i) => typeof i.suggestion === "string")).toBe(true);
    const answers = Object.fromEntries(q.items.map((i) => [i.id, i.suggestion!]));
    const result = submitQualification(w.ctx, worker.id, p.id, answers);
    expect(result.passed).toBe(false);
    expect(result.correct).toBeLessThanOrEqual(5);
  });

  it("tells workers that some guesses on check items are wrong", () => {
    const w = world();
    const p = assisted(w);
    activate(w, p.id);
    const { account: worker } = createAccount(w.ctx, "Ann");
    expect(workerProject(w.ctx, worker.id, p.id).rules.suggestions).toBe(true);
  });

  it("counts how often the released labels agree with the model", async () => {
    const w = world(3);
    const p = assisted(w);
    activate(w, p.id);
    const gold = new Map(stored(w, p.id).map((i) => [i.id, i.gold_answer]));
    // Two careful workers agree on every item: "negative" on real items 0–2 (against the model), "positive" on the rest.
    const answer = (i: { id: string; payload: unknown }) => gold.get(i.id) ?? (Number((i.payload as { text: string }).text.split(" ")[1]) < 3 ? "negative" : "positive");
    for (const name of ["Ann", "Bo"]) {
      const { account, nodeId } = await connectedWorker(w, name);
      const q = startQualification(w.ctx, account.id, p.id);
      expect(submitQualification(w.ctx, account.id, p.id, Object.fromEntries(q.items.map((i) => [i.id, gold.get(i.id)!]))).passed).toBe(true);
      const batch = requestBatch(w.ctx, account.id, p.id);
      expect(batch.items.every((i) => typeof i.suggestion === "string")).toBe(true);
      submitBatch(w.ctx, account.id, batch.id, batch.items.map((i) => ({ itemId: i.id, value: answer(i), ms: 4_000 })));
      // Nothing is released before the first payout is paid.
      if (name === "Ann") expect(modelAgreement(w.ctx, p.id)).toEqual({ agreed: 0, compared: 0 });
      for (const r of invoiceRequests(w.ctx, account.id)) await attachInvoice(w.ctx, account.id, r.transferId, w.payments.payeeInvoice(nodeId, r.amount));
      await sendTransfers(w.ctx);
    }
    const released = releasedResults(w.ctx, p.id).filter((r) => r.state === "final");
    expect(released.length).toBeGreaterThan(0);
    const against = released.filter((r) => Number((r.payload as { text: string }).text.split(" ")[1]) < 3).length;
    expect(modelAgreement(w.ctx, p.id)).toEqual({ agreed: released.length - against, compared: released.length });
    expect(released.every((r) => r.suggestion === "positive")).toBe(true);
  });
});

describe("the item file's suggestion column", () => {
  it("reads text, context and suggestion columns", () => {
    const items = parseItems("review,product,gold,prediction\nGreat,Kettle,,positive\nBad,Kettle,negative,\n", "r.csv");
    expect(items).toEqual([
      { payload: { text: "Great", context: "Kettle" }, goldAnswer: null, suggestion: "positive" },
      { payload: { text: "Bad", context: "Kettle" }, goldAnswer: "negative", suggestion: null },
    ]);
  });
});
