import type { Endpoint } from "./spec";

/**
 * Code samples for one endpoint, made from its example: the same request in cURL, Node.js (fetch, Node 18+) and Python
 * (requests). The key is read from the TF_KEY environment variable in all three. Pure, so it is unit-tested.
 */
export type Lang = "curl" | "node" | "python";

export const LANGS: { id: Lang; label: string }[] = [
  { id: "curl", label: "cURL" },
  { id: "node", label: "Node.js" },
  { id: "python", label: "Python" },
];

const indent = (text: string, pad: string) => text.replace(/\n/g, `\n${pad}`);

/** A JSON value as a Python literal (True, False, None), indented like json.dumps(indent=4). */
function pythonLiteral(value: unknown, depth = 0): string {
  const pad = "    ".repeat(depth + 1);
  const end = "    ".repeat(depth);
  if (value === null || value === undefined) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return `[\n${value.map((v) => pad + pythonLiteral(v, depth + 1)).join(",\n")},\n${end}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return "{}";
  return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${pythonLiteral(v, depth + 1)}`).join(",\n")},\n${end}}`;
}

export function snippet(lang: Lang, ep: Endpoint, origin: string): string {
  const url = origin + ep.example.path;
  const body = ep.example.body;
  const hasBody = body !== undefined && !ep.example.multipart;
  const auth = !ep.public;
  const mp = ep.example.multipart;

  if (lang === "curl") {
    const lines = [`curl ${ep.method === "GET" ? "" : `-X ${ep.method} `}${url}`];
    if (auth) lines.push(`-H "Authorization: Bearer $TF_KEY"`);
    if (mp) lines.push(`-F "${mp.field}=@${mp.file}"`);
    if (hasBody) {
      lines.push(`-H "Content-Type: application/json"`);
      lines.push(`-d '${indent(JSON.stringify(body, null, 2), "  ")}'`);
    }
    return lines.join(" \\\n  ");
  }

  if (lang === "node") {
    const headers: string[] = [];
    if (auth) headers.push("Authorization: `Bearer ${process.env.TF_KEY}`");
    if (hasBody) headers.push(`"Content-Type": "application/json"`);
    const opts: string[] = [];
    if (ep.method !== "GET") opts.push(`method: "${ep.method}"`);
    if (headers.length) opts.push(`headers: {\n    ${headers.join(",\n    ")},\n  }`);
    if (hasBody) opts.push(`body: JSON.stringify(${indent(JSON.stringify(body, null, 2), "  ")})`);
    if (mp) opts.push("body: form");
    const pre = mp ? `import { openAsBlob } from "node:fs";\n\nconst form = new FormData();\nform.append("${mp.field}", await openAsBlob("${mp.file}"), "${mp.file}");\n\n` : "";
    const call = opts.length ? `await fetch("${url}", {\n  ${opts.join(",\n  ")},\n});` : `await fetch("${url}");`;
    return `${pre}const res = ${call}\nconsole.log(await res.json());`;
  }

  const args = [`"${url}"`];
  if (auth) args.push(`headers={"Authorization": f"Bearer {os.environ['TF_KEY']}"}`);
  if (hasBody) args.push(`json=${indent(pythonLiteral(body), "    ")}`);
  if (mp) args.push(`files={"${mp.field}": open("${mp.file}", "rb")}`);
  const imports = auth ? "import os\nimport requests" : "import requests";
  return `${imports}\n\nres = requests.${ep.method.toLowerCase()}(\n    ${args.join(",\n    ")},\n)\nprint(res.json())`;
}
