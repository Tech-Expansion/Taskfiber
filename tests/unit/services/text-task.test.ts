import { describe, expect, it } from "vitest";
import { createAccount } from "~/server/services/accounts";
import { createProject, type ItemInput } from "~/server/services/projects";
import { listSamples, sampleItems } from "~/server/services/samples";
import { readDetails } from "~/server/domain/details";
import { TASK_NAMES } from "~/server/domain/categories";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { world } from "./helpers";

function textItems(gold: number, real: number): ItemInput[] {
  const items: ItemInput[] = [];
  for (let i = 0; i < gold; i++) items.push({ payload: { text: `Loved it ${i}`, context: "Kettle" }, goldAnswer: "positive" });
  for (let i = 0; i < real; i++) items.push({ payload: { text: `Review ${i}` } });
  return items;
}

describe("text classification", () => {
  it("creates a text project with the default labels and keeps the optional context", () => {
    const w = world();
    const { account } = createAccount(w.ctx, "Shop");
    const p = createProject(w.ctx, account.id, { title: "Reviews", taskType: "text", instructions: "Sentiment", price: CKB, items: textItems(12, 3) });
    expect(p.taskType).toBe("text");
    expect(p.labelSet).toEqual(["positive", "negative", "neutral"]);
    const stored = w.ctx.db.prepare("SELECT payload FROM items WHERE project_id = ? AND is_gold = 1 LIMIT 1").get(p.id) as { payload: string };
    expect(JSON.parse(stored.payload)).toEqual({ text: "Loved it 0", context: "Kettle" });
  });

  it("uses the requester's labels and refuses an item without text", () => {
    const w = world();
    const { account } = createAccount(w.ctx, "Shop");
    const items = textItems(12, 2).map((i) => (i.goldAnswer ? { ...i, goldAnswer: "ok" } : i));
    const p = createProject(w.ctx, account.id, { title: "Mod", taskType: "text", labelSet: ["ok", "spam", "abusive"], instructions: "x", price: CKB, items });
    expect(p.labelSet).toEqual(["ok", "spam", "abusive"]);
    expect(() =>
      createProject(w.ctx, account.id, { title: "Bad", taskType: "text", instructions: "x", price: CKB, items: [...textItems(12, 1), { payload: { context: "only" } as never }] }),
    ).toThrow(/needs "text"/);
  });

  it("ships the reviews sample: text items, 40 gold, a suggestion on every real item", () => {
    const sample = listSamples().find((s) => s.name === "reviews");
    expect(sample).toMatchObject({ taskType: "text", gold: 40, items: 100 });
    const items = sampleItems("reviews");
    expect(items.every((i) => typeof (i.payload as { text?: string }).text === "string")).toBe(true);
    expect(items.filter((i) => !i.goldAnswer).every((i) => typeof i.suggestion === "string")).toBe(true);
  });

  it("names every task type, and reads a category that is no longer offered as not set", () => {
    expect(TASK_NAMES).toEqual({ pairwise: "Pairwise AI rating", image: "Image classification", text: "Text classification" });
    expect(readDetails(JSON.stringify({ category: "data-collection" })).category).toBeNull();
    expect(readDetails(JSON.stringify({ category: "text-labelling" })).category).toBe("text-labelling");
  });
});
