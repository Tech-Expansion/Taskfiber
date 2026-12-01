import { existsSync, readFileSync, statSync } from "node:fs";
import { demoFile } from "./uploads";

let cached: { mtimeMs: number; id: string | null } | null = null;

/**
 * The seeded demo requester's account id (demo.json next to the database, written by scripts/seed.ts) when
 * DEMO_LOGIN=true, else null. Every visitor of /api/demo/login shares this account, so its session is read-only
 * (server/http.ts). Re-read when the seed rewrites the file.
 */
export function demoRequesterId(): string | null {
  if (process.env.DEMO_LOGIN !== "true") return null;
  const file = demoFile();
  if (!existsSync(file)) return null;
  const mtimeMs = statSync(file).mtimeMs;
  if (cached?.mtimeMs !== mtimeMs) {
    const demo = JSON.parse(readFileSync(file, "utf8")) as { requesterId?: string };
    cached = { mtimeMs, id: demo.requesterId ?? null };
  }
  return cached.id;
}
