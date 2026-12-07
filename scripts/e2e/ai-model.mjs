/**
 * The "brain" shared by the AI worker scripts (ai-worker.mjs through the site, ai-worker-api.mjs through the API): a
 * local model in Ollama (https://ollama.com, free) that picks a project and labels items from what a worker is shown,
 * and the after-run report. The model never sees an answer; only the report reads them, after the run.
 */
import { existsSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";

const SYSTEM =
  "You are a careful worker on a data-labelling marketplace. Follow the project's instructions exactly. Judge each item on its own. Think briefly in 'reasoning' first, then give your answer. Reply only with the JSON asked for.";

/** Throws unless Ollama runs at `ollama` and has `model`. */
export async function checkOllama(ollama, model) {
  const tags = await fetch(`${ollama}/api/tags`).then((r) => r.json(), () => null);
  if (!tags) throw new Error(`Ollama is not running at ${ollama}`);
  if (!tags.models.some((m) => m.name === model || m.name === `${model}:latest`)) throw new Error(`Ollama has no model ${model}: run "ollama pull ${model}"`);
}

/**
 * The model as a worker. `fetchImage(path)` returns an item's image as base64 (the scripts fetch it the way their
 * worker does: the browser's session, or the API token).
 */
export function aiModel({ model, ollama, fetchImage }) {
  let thinkOff = true;

  /**
   * One chat turn, the reply constrained to JSON (Ollama structured outputs): a short `reasoning` first (small models
   * answer a forced one-word choice worse than one they have reasoned about: gemma3:4b said 3 + 2 = 6 without it), then
   * `key`, one of `choices`.
   */
  async function ask(messages, key, choices) {
    const body = {
      model,
      messages,
      stream: false,
      format: {
        type: "object",
        properties: { reasoning: { type: "string", maxLength: 400 }, [key]: { type: "string", enum: choices } },
        required: ["reasoning", key],
      },
      options: { temperature: 0 },
      ...(thinkOff ? { think: false } : {}),
    };
    const res = await fetch(`${ollama}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) {
      // Models without a thinking mode refuse the `think` field: ask again without it.
      if (thinkOff && /think/i.test(text)) {
        thinkOff = false;
        return ask(messages, key, choices);
      }
      throw new Error(`Ollama ${res.status}: ${text.slice(0, 200)}`);
    }
    const content = JSON.parse(text).message?.content ?? "";
    let value = null;
    try {
      value = JSON.parse(content)[key];
    } catch {
      value = null;
    }
    const exact = choices.find((c) => c.toLowerCase() === String(value ?? "").trim().toLowerCase());
    if (exact) return { value: exact, clean: true, raw: content };
    // Not valid JSON or not a choice: the first choice named in the reply, else the first choice (counted in the report).
    const named = choices.find((c) => content.toLowerCase().includes(c.toLowerCase()));
    return { value: named ?? choices[0], clean: false, raw: content };
  }

  /** The model's label for one item, from the item as a worker is shown it. */
  async function label(project, item) {
    const p = item.payload;
    const labels = project.labelSet;
    let text;
    const images = [];
    if (project.taskType === "pairwise") {
      text = `Instructions:\n${project.instructions}\n\nPrompt:\n${p.prompt}\n\nResponse A:\n${p.responseA}\n\nResponse B:\n${p.responseB}\n\nWhich response is better? Answer "A" or "B".`;
    } else if (project.taskType === "text") {
      text = `Instructions:\n${project.instructions}\n\nText:\n${p.text}${p.context ? `\n\nContext:\n${p.context}` : ""}\n\nChoose exactly one label: ${labels.join(", ")}.`;
    } else {
      images.push(await fetchImage(p.image));
      text = `Instructions:\n${project.instructions}\n\n${p.caption ? `Caption: ${p.caption}\n\n` : ""}Look at the image. Choose exactly one label: ${labels.join(", ")}.`;
    }
    return ask(
      [
        { role: "system", content: SYSTEM },
        { role: "user", content: text, ...(images.length ? { images } : {}) },
      ],
      "label",
      project.taskType === "pairwise" ? ["A", "B"] : labels,
    );
  }

  /** The model picks the project to work on, from what the project list shows a worker. */
  async function pickProject(projects) {
    const list = projects.map((p) => ({
      id: p.id,
      title: p.title,
      task: p.taskType,
      payPerItemCkb: Number(BigInt(p.price)) / 1e8,
      itemsLeft: p.itemsForYou,
      canEarnCkb: Math.round((Number(BigInt(p.price)) / 1e8) * p.itemsForYou * 100) / 100,
      alreadyQualified: p.standing.status === "active",
      labels: p.labelSet,
      instructions: p.instructions.slice(0, 300),
    }));
    const r = await ask(
      [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: `You can work on one of these projects:\n${JSON.stringify(list, null, 1)}\n\nPick the project where you can label accurately (a project you are not qualified on starts with a test of 10 items with known answers) and earn the most in total (canEarnCkb: the pay for all the items left). Reply with its id.`,
        },
      ],
      "projectId",
      list.map((p) => p.id),
    );
    return projects.find((p) => p.id === r.value);
  }

  return { label, pickProject };
}

/**
 * After the run only: how many of the model's answers were right, from the local database (gold answers), the sample
 * files' authors' answers (real items) and, for the sums test, the sum itself. `log` is [{ kind, answers: Map(itemId →
 * { value, clean, ms }) }]. Prints the wrong answers, and any answer the server stored differently from the model's (a
 * wrong key press would show there), for the worker `accountId`.
 */
export function printReport(log, model, accountId) {
  const path =
    process.env.DATABASE_PATH ?? (existsSync(".env.local") ? /^DATABASE_PATH=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1]?.trim() : undefined);
  if (!path || !existsSync(path) || log.length === 0) return;
  const db = new Database(path, { readonly: true });
  const truth = new Map();
  for (const file of ["pairwise", "pets", "reviews"]) {
    if (!existsSync(`data/samples/${file}.json`)) continue;
    for (const it of JSON.parse(readFileSync(`data/samples/${file}.json`, "utf8")).items) {
      const t = it.goldAnswer ?? it.simTruth;
      if (t) truth.set(it.payload.prompt ?? it.payload.image ?? it.payload.text, t);
    }
  }
  console.log(`\nReport (${model}):`);
  const storedOf = (kind, projectId, itemId) => {
    if (!accountId) return undefined;
    if (kind === "qualification") {
      const q = db.prepare("SELECT answers FROM qualifications WHERE account_id = ? AND project_id = ?").get(accountId, projectId);
      return q?.answers ? JSON.parse(q.answers)[itemId] : undefined;
    }
    return db.prepare("SELECT value FROM labels WHERE item_id = ? AND account_id = ?").get(itemId, accountId)?.value;
  };
  for (const { kind, project, answers } of log) {
    let gold = 0, goldRight = 0, real = 0, realRight = 0, unclean = 0, ms = 0;
    const wrong = [];
    for (const [id, a] of answers) {
      const row = db.prepare("SELECT payload, is_gold, gold_answer FROM items WHERE id = ?").get(id);
      const p = JSON.parse(row.payload);
      const sum = /(\d+)\s*\+\s*(\d+)|add (\d+) and (\d+)/i.exec(p.text ?? "");
      const right = row.gold_answer ?? truth.get(p.prompt ?? p.image ?? p.text) ?? (sum ? String(Number(sum[1] ?? sum[3]) + Number(sum[2] ?? sum[4])) : undefined);
      const stored = storedOf(kind, project.id, id);
      if (row.is_gold) {
        gold++;
        if (a.value === right) goldRight++;
      } else if (right) {
        real++;
        if (a.value === right) realRight++;
      }
      if (right && a.value !== right) wrong.push(`${(p.text ?? p.prompt ?? p.image ?? "").slice(0, 50)} → model ${a.value}, right ${right}`);
      if (stored !== undefined && stored !== a.value) wrong.push(`${id}: the model said ${a.value} but the server stored ${stored}`);
      if (!a.clean) unclean++;
      ms += a.ms;
    }
    console.log(
      `  ${kind.padEnd(13)} check items ${goldRight}/${gold} right · real items ${realRight}/${real} match the authors' answer · ${(ms / answers.size / 1000).toFixed(1)} s an item${unclean ? ` · ${unclean} replies not clean JSON` : ""}`,
    );
    for (const w of wrong) console.log(`      ${w}`);
  }
}
