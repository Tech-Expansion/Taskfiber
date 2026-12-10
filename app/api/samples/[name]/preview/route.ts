import { json, route } from "~/server/http";
import { loadSample } from "~/server/services/samples";

export const dynamic = "force-dynamic";

/**
 * Three real items of a sample, for New project's "Preview as worker": what a worker will see, never a gold item or a
 * gold answer (LESSONS P1).
 */
export const GET = route<{ name: string }>(async (_req, { params }) => {
  const sample = loadSample(params.name);
  const items = sample.items
    .filter((i) => !i.goldAnswer)
    .slice(0, 3)
    .map((i, n) => ({ id: `preview-${n + 1}`, payload: i.payload, ...(i.suggestion ? { suggestion: i.suggestion } : {}) }));
  return json({ items, labelSet: sample.labelSet ?? null, instructions: sample.instructions ?? null });
});
