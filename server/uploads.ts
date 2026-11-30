import { dirname, join } from "node:path";

/** Image types the app stores and serves back, by MIME type. */
export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
export const TYPE_BY_EXT: Record<string, string> = Object.fromEntries(Object.entries(IMAGE_TYPES).map(([type, ext]) => [ext, type]));
export const UPLOAD_MAX_BYTES = 3 * 1024 * 1024;
export const UPLOAD_MAX_FILES = 200;
/** Stored names: 24 hex characters and a known extension. */
export const UPLOAD_NAME = /^[0-9a-f]{24}\.(jpg|png|webp|gif)$/;

/** Runtime state (database, uploads, demo.json) lives in the database's folder: data/ by default, outside the repo locally. */
export const stateDir = (): string => dirname(process.env.DATABASE_PATH || "data/taskfiber.db");

/** Uploaded images live next to the database. */
export const uploadDir = (): string => join(stateDir(), "uploads");

/** The seeded demo's ids (scripts/seed.ts). */
export const demoFile = (): string => join(stateDir(), "demo.json");
