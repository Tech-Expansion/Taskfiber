import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ADMIN_COOKIE, body, json, route } from "~/server/http";
import { AppError } from "~/server/util";

export const dynamic = "force-dynamic";

/** Exchanges ADMIN_TOKEN for an httpOnly admin cookie. */
export const POST = route(async (req, { app }) => {
  const { token } = await body(req, z.object({ token: z.string().max(200) }));
  const expected = app.env.adminToken;
  const ok = !!expected && token.length === expected.length && timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  if (!ok) throw new AppError(401, "admin_only", "Wrong admin token.");
  const res = json({ ok: true });
  res.cookies.set({
    name: ADMIN_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 7 * 86_400,
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
  });
  return res;
});
