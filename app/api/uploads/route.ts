import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { json, requireAccount, route } from "~/server/http";
import { IMAGE_TYPES, UPLOAD_MAX_BYTES, UPLOAD_MAX_FILES, uploadDir } from "~/server/uploads";
import { badRequest } from "~/server/util";

export const dynamic = "force-dynamic";

/**
 * Stores images for an image-classification project and answers their paths (/api/files/<name>). The pages are
 * cross-origin isolated, so item images must come from this site.
 */
export const POST = route(async (req, { app }) => {
  await requireAccount(app, req);
  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => typeof f !== "string");
  if (files.length === 0 || files.length > UPLOAD_MAX_FILES) throw badRequest(`Upload 1 to ${UPLOAD_MAX_FILES} images at a time.`);
  const dir = uploadDir();
  mkdirSync(dir, { recursive: true });
  const saved = [];
  for (const file of files) {
    const ext = IMAGE_TYPES[file.type];
    if (!ext) throw badRequest(`${file.name}: only JPEG, PNG, WebP or GIF images.`);
    if (file.size > UPLOAD_MAX_BYTES) throw badRequest(`${file.name}: at most 3 MB per image.`);
    const name = `${randomBytes(12).toString("hex")}.${ext}`;
    writeFileSync(join(dir, name), Buffer.from(await file.arrayBuffer()));
    saved.push({ original: file.name, path: `/api/files/${name}` });
  }
  return json({ files: saved });
});
