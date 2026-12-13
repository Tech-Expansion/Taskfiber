import { FakeChain } from "~/server/chain/fake-chain";
import type { AppContext } from "~/server/context";
import { openDb } from "~/server/db/db";
import { readEnv } from "~/server/env";
import { FakePayments } from "~/server/payments/fake-payments";
import { createAccount, registerNode } from "~/server/services/accounts";
import { createProject, type ItemInput } from "~/server/services/projects";
import { SHANNONS_PER_CKB as CKB } from "~/server/domain/money";
import { one } from "~/server/db/db";

/** A deterministic random source (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TestWorld {
  ctx: AppContext;
  payments: FakePayments;
  chain: FakeChain;
  advance: (ms: number) => void;
}

export function world(seed = 42): TestWorld {
  let t = 1_800_000_000_000;
  const payments = new FakePayments(() => t);
  const chain = new FakeChain();
  const ctx: AppContext = {
    db: openDb(":memory:"),
    payments,
    chain,
    env: { ...readEnv({}), paymentsDriver: "fake", platformDialAddrs: ["/ip4/127.0.0.1/tcp/8328/ws/p2p/QmTest"] },
    now: () => t,
    random: seeded(seed),
  };
  return { ctx, payments, chain, advance: (ms) => (t += ms) };
}

/** Pairwise items: `gold` gold items whose answer is "A", then `real` real items. */
export function pairwiseItems(gold: number, real: number): ItemInput[] {
  const items: ItemInput[] = [];
  for (let i = 0; i < gold; i++) items.push({ payload: { prompt: `gold ${i}`, responseA: "right", responseB: "wrong" }, goldAnswer: "A" });
  for (let i = 0; i < real; i++) items.push({ payload: { prompt: `real ${i}`, responseA: "a", responseB: "b" } });
  return items;
}

export function requesterWithProject(w: TestWorld, opts: { gold?: number; real?: number; price?: bigint } = {}) {
  const { account } = createAccount(w.ctx, "Lab");
  const project = createProject(w.ctx, account.id, {
    title: "Rate answers",
    taskType: "pairwise",
    instructions: "Pick the better answer.",
    price: opts.price ?? CKB,
    items: pairwiseItems(opts.gold ?? 40, opts.real ?? 40),
  });
  return { requester: account, project };
}

let nodeCounter = 0;

/** A worker account with an external node that is connected to the platform and has a ready channel. */
export async function connectedWorker(w: TestWorld, name: string, channelCkb = 500n) {
  const { account } = createAccount(w.ctx, name);
  const nodeId = "02" + (++nodeCounter).toString(16).padStart(64, "0");
  await registerNode(w.ctx, account.id, { nodeId, kind: "external" });
  w.payments.connected.add(nodeId);
  const { temporaryChannelId } = await w.payments.openChannel({ peer: nodeId, amount: channelCkb * CKB, currency: "CKB" });
  w.payments.readyChannel(temporaryChannelId, 100n * CKB);
  return { account, nodeId };
}

/** The item's gold answer, read from the database (what a perfect worker would answer). */
export function goldOf(w: TestWorld, itemId: string): string | null {
  return one<{ gold_answer: string | null }>(w.ctx.db, "SELECT gold_answer FROM items WHERE id = ?", itemId)!.gold_answer;
}
