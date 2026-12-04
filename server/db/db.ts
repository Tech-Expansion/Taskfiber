import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { MIGRATIONS } from "./schema";

export type Db = Database.Database;

/**
 * Opens (and migrates) the SQLite database at `path`; ":memory:" for tests. WAL lets the pages read while the engine
 * writes; foreign keys are enforced; a busy writer is waited for instead of failing.
 */
export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const row = db.prepare("SELECT version FROM schema_version").get() as { version: number } | undefined;
  const current = row?.version ?? 0;
  if (current > MIGRATIONS.length) throw new Error(`database schema ${current} is newer than this app (${MIGRATIONS.length})`);
  const apply = db.transaction(() => {
    for (let v = current; v < MIGRATIONS.length; v++) db.exec(MIGRATIONS[v]!);
    // A rebuilt table must leave every reference valid, or nothing is applied.
    const broken = db.prepare("PRAGMA foreign_key_check").all();
    if (broken.length) throw new Error(`migration left ${broken.length} broken foreign keys: ${JSON.stringify(broken.slice(0, 3))}`);
    db.prepare("DELETE FROM schema_version").run();
    db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(MIGRATIONS.length);
  });
  if (current >= MIGRATIONS.length) return;
  // Table rebuilds (migration 3) drop a referenced table: foreign keys must be off, which SQLite only allows outside a
  // transaction (https://sqlite.org/lang_altertable.html#otheralter).
  const fk = db.pragma("foreign_keys", { simple: true });
  db.pragma("foreign_keys = OFF");
  try {
    apply();
  } finally {
    if (fk) db.pragma("foreign_keys = ON");
  }
}

/** Runs `fn` in one transaction (BEGIN IMMEDIATE, so two writers never interleave); nested calls join it. */
export function tx<T>(db: Db, fn: () => T): T {
  if (db.inTransaction) return fn();
  return db.transaction(fn).immediate();
}

/** One row as T, or undefined. */
export const one = <T>(db: Db, sql: string, ...params: unknown[]): T | undefined => db.prepare(sql).get(...params) as T | undefined;

/** All rows as T[]. */
export const all = <T>(db: Db, sql: string, ...params: unknown[]): T[] => db.prepare(sql).all(...params) as T[];

/** Runs a statement; returns the number of changed rows. */
export const run = (db: Db, sql: string, ...params: unknown[]): number => db.prepare(sql).run(...params).changes;
