import { json, route } from "~/server/http";
import { publicStats } from "~/server/services/views";

export const dynamic = "force-dynamic";

export const GET = route(async (_req, { app }) => json({ stats: publicStats(app) }));
