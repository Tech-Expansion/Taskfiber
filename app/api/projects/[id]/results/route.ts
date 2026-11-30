import { NextResponse } from "next/server";
import { json, requireAccount, route } from "~/server/http";
import { requireOwner } from "~/server/services/projects";
import { releasedResults, resultsCsv } from "~/server/services/results";

export const dynamic = "force-dynamic";

/** Released results only: final items whose every label is paid (pay first, release after). ?format=csv, ?full=1. */
export const GET = route<{ id: string }>(async (req, { app, params }) => {
  const account = await requireAccount(app, req);
  const project = requireOwner(app, params.id, account.id);
  const full = req.nextUrl.searchParams.get("full") === "1";
  const rows = releasedResults(app, params.id, { full });
  const name = `taskfiber-${project.id}${full ? "-full" : ""}`;
  if (req.nextUrl.searchParams.get("format") === "csv") {
    return new NextResponse(resultsCsv(project, rows), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}.csv"` },
    });
  }
  const download = req.nextUrl.searchParams.get("download") === "1";
  return json(
    { project: { id: project.id, title: project.title, taskType: project.taskType, labelSet: project.labelSet }, results: rows },
    download ? { headers: { "content-disposition": `attachment; filename="${name}.json"` } } : undefined,
  );
});
