import { json, route } from "~/server/http";
import { listSamples } from "~/server/services/samples";

export const dynamic = "force-dynamic";

/** The demo datasets a project can start from: sizes and labels, never answers. */
export const GET = route(async () => json({ samples: listSamples() }));
