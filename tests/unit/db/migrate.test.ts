import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "~/server/db/db";
import { MIGRATIONS } from "~/server/db/schema";

/** A database file at schema 2 (before the text task type) with one project, its items and a ledger row. */
function schema2Db(): { dir: string; path: string } {
  const dir = mkdtempSync(join(tmpdir(), "tf-migrate-"));
  const path = join(dir, "v2.db");
  const db = new Database(path);
  db.pragma("foreign_keys = ON");
  db.exec(MIGRATIONS[0]!);
  db.exec(MIGRATIONS[1]!);
  db.exec("CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (2);");
  db.prepare("INSERT INTO accounts (id, name, is_bot, created_at) VALUES ('acc_1', 'Lab', 0, 1)").run();
  db.prepare(
    "INSERT INTO projects (id, requester_id, title, task_type, label_set, instructions, price, settings, details, status, created_at, updated_at) VALUES ('prj_1', 'acc_1', 'Old', 'pairwise', '[\"A\",\"B\"]', 'Pick', '100000000', '{}', '{\"summary\":\"kept\"}', 'active', 1, 1)",
  ).run();
  db.prepare("INSERT INTO items (id, project_id, seq, payload, is_gold, gold_answer, state, next_slot, labels_needed) VALUES ('itm_1', 'prj_1', 0, '{}', 1, 'A', 'open', NULL, 0)").run();
  db.prepare("INSERT INTO ledger (project_id, kind, amount, ref, created_at) VALUES ('prj_1', 'funding', '500', 'fnd_1', 1)").run();
  db.close();
  return { dir, path };
}

describe("migrations", () => {
  let dir = "";
  const opened: { close: () => void; open: boolean }[] = [];
  const open = (path: string) => {
    const db = openDb(path);
    opened.push(db);
    return db;
  };
  afterEach(() => {
    for (const db of opened.splice(0)) if (db.open) db.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("moves a schema-2 database to the latest schema with its rows and foreign keys intact", () => {
    const made = schema2Db();
    dir = made.dir;
    const db = open(made.path);
    expect((db.prepare("SELECT version FROM schema_version").get() as { version: number }).version).toBe(MIGRATIONS.length);
    const p = db.prepare("SELECT * FROM projects WHERE id = 'prj_1'").get() as Record<string, unknown>;
    expect(p).toMatchObject({ title: "Old", task_type: "pairwise", details: '{"summary":"kept"}', status: "active", price: "100000000" });
    expect(db.prepare("SELECT COUNT(*) n FROM items WHERE project_id = 'prj_1'").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT COUNT(*) n FROM ledger WHERE project_id = 'prj_1'").get()).toEqual({ n: 1 });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    db.close();
  });

  it("accepts the text task type after migrating, and still enforces foreign keys", () => {
    const made = schema2Db();
    dir = made.dir;
    const db = open(made.path);
    db.prepare(
      "INSERT INTO projects (id, requester_id, title, task_type, label_set, instructions, price, settings, status, created_at, updated_at) VALUES ('prj_2', 'acc_1', 'Reviews', 'text', '[\"positive\",\"negative\"]', 'x', '1', '{}', 'funding', 2, 2)",
    ).run();
    expect(() =>
      db.prepare("INSERT INTO items (id, project_id, seq, payload, is_gold, state, labels_needed) VALUES ('itm_x', 'prj_missing', 0, '{}', 0, 'open', 1)").run(),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      db.prepare(
        "INSERT INTO projects (id, requester_id, title, task_type, label_set, instructions, price, settings, status, created_at, updated_at) VALUES ('prj_3', 'acc_1', 'Bad', 'audio', '[]', 'x', '1', '{}', 'funding', 2, 2)",
      ).run(),
    ).toThrow(/CHECK/);
    db.close();
  });
});
