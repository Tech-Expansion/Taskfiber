import { z } from "zod";
import { body, json, requireAccount, route } from "~/server/http";
import { nodeOf, registerNode } from "~/server/services/accounts";

export const dynamic = "force-dynamic";

const lock = z.object({ codeHash: z.string(), hashType: z.enum(["type", "data", "data1", "data2"]), args: z.string() });

export const GET = route(async (req, { app }) => json({ node: nodeOf(app, (await requireAccount(app, req)).id) }));

/** Registers the account's Fiber node: a browser node with its funding lock, or an fnn node the account runs. */
export const POST = route(async (req, { app }) => {
  const account = await requireAccount(app, req);
  const input = await body(req, z.object({ nodeId: z.string(), kind: z.enum(["browser", "external"]), fundingLock: lock.nullable().optional() }));
  return json({ node: await registerNode(app, account.id, input) });
});
