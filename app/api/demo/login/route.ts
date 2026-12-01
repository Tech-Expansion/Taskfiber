import { existsSync, readFileSync } from "node:fs";
import { NextResponse } from "next/server";
import { route, sessionCookie } from "~/server/http";
import { newSession, SESSION_TTL_MS } from "~/server/services/accounts";
import { demoFile } from "~/server/uploads";
import { AppError } from "~/server/util";

export const dynamic = "force-dynamic";

/**
 * Signs a visitor in as the seeded demo requester (demo.json next to the database, written by scripts/seed.ts), so judges can open the
 * funded demo projects. Off unless DEMO_LOGIN=true. A worker needs no demo account: anyone can start working.
 */
export const GET = route(async (_req, { app }) => {
  if (process.env.DEMO_LOGIN !== "true") throw new AppError(404, "not_found", "Demo login is off.");
  if (!existsSync(demoFile())) throw new AppError(404, "not_found", "The demo is not seeded.");
  const demo = JSON.parse(readFileSync(demoFile(), "utf8")) as { requesterId: string };
  const token = newSession(app, demo.requesterId);
  // A relative Location: behind the tunnel, req.url carries the container's address (https://0.0.0.0:3200), not the
  // public hostname.
  const res = new NextResponse(null, { status: 307, headers: { location: "/requester" } });
  res.cookies.set(sessionCookie(token, SESSION_TTL_MS));
  return res;
});
