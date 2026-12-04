/**
 * Reads a requester's item file (JSON or CSV) into items: pairwise {prompt, responseA, responseB, gold?}, image
 * {image, caption?, gold?} or text {text, context?, gold?}; any of them may carry a suggestion (the requester's model's
 * guess). Column names are matched loosely (response_a, responseA, "response a"…). An empty gold cell means a real item.
 */

export interface DraftItem {
  payload: Record<string, string>;
  goldAnswer: string | null;
  suggestion: string | null;
}

const norm = (k: string) => k.toLowerCase().replace(/[^a-z]/g, "");
const ALIASES: Record<string, string> = {
  prompt: "prompt",
  question: "prompt",
  responsea: "responseA",
  answera: "responseA",
  a: "responseA",
  responseb: "responseB",
  answerb: "responseB",
  b: "responseB",
  image: "image",
  imageurl: "image",
  url: "image",
  path: "image",
  file: "image",
  filename: "image",
  caption: "caption",
  text: "text",
  review: "text",
  message: "text",
  comment: "text",
  content: "text",
  body: "text",
  context: "context",
  product: "context",
  subject: "context",
  suggestion: "suggestion",
  suggested: "suggestion",
  suggestedlabel: "suggestion",
  prediction: "suggestion",
  predicted: "suggestion",
  modellabel: "suggestion",
  guess: "suggestion",
  gold: "gold",
  goldanswer: "gold",
  answer: "gold",
  label: "gold",
};

function toItem(row: Record<string, unknown>): DraftItem {
  const payload: Record<string, string> = {};
  let gold: string | null = null;
  let suggestion: string | null = null;
  for (const [k, v] of Object.entries(row)) {
    const key = ALIASES[norm(k)];
    if (!key || v === null || v === undefined) continue;
    const text = String(v).trim();
    if (key === "gold") gold = text || null;
    else if (key === "suggestion") suggestion = text || null;
    else if (text) payload[key] = text;
  }
  return { payload, goldAnswer: gold, suggestion };
}

/** RFC 4180-ish CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ""])));
}

export function parseItems(text: string, fileName: string): DraftItem[] {
  const trimmed = text.trim();
  if (fileName.toLowerCase().endsWith(".json") || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const data = JSON.parse(trimmed) as unknown;
    const list = Array.isArray(data) ? data : Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : null;
    if (!list) throw new Error("The JSON must be an array of items, or { \"items\": [...] }.");
    return list.map((r) => {
      const obj = r as Record<string, unknown>;
      // Accept TaskFiber's own shape too: { payload: {...}, goldAnswer }.
      if (obj.payload && typeof obj.payload === "object") return toItem({ ...(obj.payload as Record<string, unknown>), gold: obj.goldAnswer ?? obj.gold });
      return toItem(obj);
    });
  }
  return parseCsv(text).map(toItem);
}
