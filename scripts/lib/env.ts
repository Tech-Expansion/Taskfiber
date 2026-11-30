import { existsSync, readFileSync } from "node:fs";

/** Loads .env.local (then .env) into process.env for scripts run outside Next.js; existing variables win. */
export function loadEnvFiles(files = [".env.local", ".env"]): void {
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || line.trim().startsWith("#")) continue;
      const value = m[2]!.replace(/^"(.*)"$/, "$1");
      if (process.env[m[1]!] === undefined) process.env[m[1]!] = value;
    }
  }
}
