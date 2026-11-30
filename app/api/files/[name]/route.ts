import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { route } from "~/server/http";
import { TYPE_BY_EXT, UPLOAD_NAME, uploadDir } from "~/server/uploads";
import { notFound } from "~/server/util";

export const dynamic = "force-dynamic";

/** Serves an uploaded image (same origin, so isolated pages can show it). */
export const GET = route<{ name: string }>(async (_req, { params }) => {
  if (!UPLOAD_NAME.test(params.name)) throw notFound("File");
  const path = join(uploadDir(), params.name);
  if (!existsSync(path)) throw notFound("File");
  const ext = params.name.split(".").pop()!;
  return new NextResponse(readFileSync(path), {
    headers: {
      "content-type": TYPE_BY_EXT[ext]!,
      "cache-control": "public, max-age=31536000, immutable",
      "cross-origin-resource-policy": "same-origin",
    },
  });
});
