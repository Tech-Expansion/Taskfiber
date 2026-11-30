#!/usr/bin/env node
/**
 * Copies CKBolt code into vendor/ckbolt/ byte for byte, and proves later that it is unchanged.
 *
 *   node scripts/vendor-ckbolt.mjs sync    copy the entries of vendor/ckbolt/entries.json and every file they import,
 *                                          from each repo's committed HEAD, and write manifest.json
 *   node scripts/vendor-ckbolt.mjs check   every vendored file matches manifest.json (SHA-256), no file is extra or
 *                                          missing; when the CKBolt repos are present, also equals the recorded commit
 *   node scripts/vendor-ckbolt.mjs diff    which vendored files changed upstream since the recorded commits
 *
 * Files are read with `git show <commit>:<path>`, so the copy equals the commit, not a working copy (CKBolt's repos are
 * checked out with core.autocrlf). Imports are followed: relative ones for the hub (CommonJS, extensionless), and the
 * `@/` alias plus relative ones for the web app. Package imports are recorded, not copied.
 *
 * TaskFiber's own tool, written for this repository. Allowed by the organiser's answer of 2026-11-30
 * (docs/ARCHITECTURE.md, "Reuse from CKBolt"); the licence of the copied code is in vendor/ckbolt/LICENSE.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "vendor", "ckbolt");
const ENTRIES = join(VENDOR, "entries.json");
const MANIFEST = join(VENDOR, "manifest.json");
/** Files in vendor/ckbolt/ that the tool owns or that are written by hand; never treated as vendored code. */
const OWN_FILES = new Set(["entries.json", "manifest.json", "SOURCE.md", "LICENSE"]);
const RESOLVE_SUFFIXES = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
const SOURCE_EXTENSIONS = /\.(ts|tsx|js|mjs)$/;

/** import/export ... from "x", import "x", import("x"), require("x"). Comments are not parsed: a false hit only adds a file. */
const IMPORT_PATTERNS = [
  /\b(?:import|export)\s+(?:type\s+)?[^'";]*?\sfrom\s+["']([^"']+)["']/g,
  /\bimport\s+["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const git = (repoDir, args, encoding = "utf8") => execFileSync("git", ["-C", repoDir, ...args], { encoding, maxBuffer: 64 * 1024 * 1024 });

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function repoDirOf(repo) {
  return resolve(ROOT, repo.path);
}

function specifiersOf(text) {
  const found = new Set();
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of text.matchAll(pattern)) found.add(match[1]);
  }
  return [...found];
}

/** The repo path a specifier points at, or null for a package import. */
function resolveSpecifier(fromPath, spec, repo, tracked) {
  let base;
  if (spec.startsWith("./") || spec.startsWith("../")) base = posix.normalize(posix.join(posix.dirname(fromPath), spec));
  else if (repo.importStyle === "alias" && spec.startsWith("@/")) base = spec.slice(2);
  else return null;
  for (const suffix of RESOLVE_SUFFIXES) {
    if (tracked.has(base + suffix)) return base + suffix;
  }
  throw new Error(`${fromPath}: cannot resolve "${spec}" in ${repo.path}`);
}

function packageName(spec) {
  if (spec.startsWith("node:")) return null;
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** Every file the entries need, read from `commit`, with the packages they import. */
function collect(name, repo, commit) {
  const dir = repoDirOf(repo);
  const tracked = new Set(git(dir, ["ls-tree", "-r", "--name-only", commit]).split("\n").filter(Boolean));
  const files = new Map();
  const packages = new Set();
  const queue = [...repo.entries, ...(repo.files ?? [])];
  const plain = new Set(repo.files ?? []);
  while (queue.length > 0) {
    const path = queue.shift();
    if (files.has(path)) continue;
    if (!tracked.has(path)) throw new Error(`${name}: ${path} is not committed at ${commit}`);
    const bytes = git(dir, ["show", `${commit}:${path}`], "buffer");
    files.set(path, bytes);
    if (plain.has(path) || !SOURCE_EXTENSIONS.test(path)) continue;
    for (const spec of specifiersOf(bytes.toString("utf8"))) {
      const target = resolveSpecifier(path, spec, repo, tracked);
      if (target) queue.push(target);
      else {
        const pkg = packageName(spec);
        if (pkg) packages.add(pkg);
      }
    }
  }
  return { files, packages: [...packages].sort() };
}

function listVendored(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const full = join(d, entry);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(dir, full).split("\\").join("/"));
    }
  };
  walk(dir);
  return out;
}

function sync() {
  const { repos } = readJson(ENTRIES);
  const manifest = { note: "Generated by scripts/vendor-ckbolt.mjs sync. Do not edit.", repos: {} };
  for (const [name, repo] of Object.entries(repos)) {
    const dir = repoDirOf(repo);
    const commit = git(dir, ["rev-parse", "HEAD"]).trim();
    const { files, packages } = collect(name, repo, commit);
    const target = join(VENDOR, name);
    for (const stale of listVendored(target)) {
      if (!files.has(stale)) rmSync(join(target, stale));
    }
    const hashes = {};
    for (const [path, bytes] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const out = join(target, path);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, bytes);
      hashes[path] = sha256(bytes);
    }
    manifest.repos[name] = { source: repo.source, commit, files: hashes, packages };
    console.log(`${name}: ${files.size} files at ${commit.slice(0, 7)}; packages: ${packages.join(", ") || "none"}`);
  }
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
}

function check() {
  const { repos: entries } = readJson(ENTRIES);
  const manifest = readJson(MANIFEST);
  const problems = [];
  for (const [name, recorded] of Object.entries(manifest.repos)) {
    const target = join(VENDOR, name);
    const present = new Set(listVendored(target));
    for (const [path, hash] of Object.entries(recorded.files)) {
      if (!present.has(path)) {
        problems.push(`${name}/${path}: missing`);
        continue;
      }
      present.delete(path);
      if (sha256(readFileSync(join(target, path))) !== hash) problems.push(`${name}/${path}: changed since the copy`);
    }
    for (const extra of present) problems.push(`${name}/${extra}: not in manifest.json`);
    const repo = entries[name];
    const dir = repo && repoDirOf(repo);
    if (dir && existsSync(join(dir, ".git"))) {
      for (const [path, hash] of Object.entries(recorded.files)) {
        const upstream = git(dir, ["show", `${recorded.commit}:${path}`], "buffer");
        if (sha256(upstream) !== hash) problems.push(`${name}/${path}: differs from ${recorded.commit.slice(0, 7)}`);
      }
    }
  }
  if (problems.length > 0) {
    console.error(`vendor check failed:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  const counts = Object.entries(manifest.repos).map(([name, r]) => `${name} ${Object.keys(r.files).length}`);
  console.log(`vendor check ok (${counts.join(", ")} files)`);
}

function diff() {
  const { repos: entries } = readJson(ENTRIES);
  const manifest = readJson(MANIFEST);
  for (const [name, recorded] of Object.entries(manifest.repos)) {
    const dir = repoDirOf(entries[name]);
    const head = git(dir, ["rev-parse", "HEAD"]).trim();
    const changed = git(dir, ["diff", "--name-only", recorded.commit, head, "--", ...Object.keys(recorded.files)]).trim();
    console.log(`${name}: ${recorded.commit.slice(0, 7)}..${head.slice(0, 7)}: ${changed ? `\n  ${changed.split("\n").join("\n  ")}` : "no vendored file changed"}`);
  }
}

const command = process.argv[2];
if (command === "sync") sync();
else if (command === "check") check();
else if (command === "diff") diff();
else {
  console.error("usage: node scripts/vendor-ckbolt.mjs sync|check|diff");
  process.exit(2);
}
