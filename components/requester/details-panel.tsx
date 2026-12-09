"use client";

import { useEffect, useState } from "react";
import { CopyValue, Panel, Tag } from "~/components/app/kit";
import { closeDate } from "~/components/work/project-facts";
import type { ProjectDetailsView } from "~/components/work/worker-side";
import { CATEGORY_NAMES } from "~/server/domain/categories";

export type RequesterDetails = ProjectDetailsView & { internalNote: string };
export interface RequesterRules {
  qualificationItems: number;
  qualificationPass: number;
  minAccuracy: number;
  batchTtlMs: number;
}

/** The requester's view of what workers are told and the rules set: the share link of an unlisted project, the note. */
export function DetailsPanel({ projectId, details: d, settings: r }: { projectId: string; details: RequesterDetails; settings: RequesterRules }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const link = `${origin}/work/${projectId}`;
  return (
    <Panel label="Project details">
      <div className="space-y-3 text-xs text-muted-foreground">
        {d.summary && <p className="text-sm leading-relaxed text-white/90">{d.summary}</p>}
        <div className="flex flex-wrap gap-2">
          <Tag tone={d.visibility === "public" ? "ok" : "idle"}>{d.visibility === "public" ? "Public" : "Unlisted"}</Tag>
          {d.category && <Tag>{CATEGORY_NAMES[d.category]}</Tag>}
          {d.sensitive && <Tag tone="warn">Sensitive content</Tag>}
          {d.languages.length > 0 && <Tag>{d.languages.join(" · ")}</Tag>}
        </div>
        {d.visibility === "unlisted" && origin && (
          <div className="space-y-1">
            <div>Only people with this link see the project. Send it to your workers:</div>
            <CopyValue value={link} />
          </div>
        )}
        {d.tags.length > 0 && <div>{d.tags.map((t) => `#${t}`).join(" ")}</div>}
        {(d.organization || d.website) && (
          <div>
            Shown as <span className="text-white">{d.organization || "your account name"}</span>
            {d.website && <> · {new URL(d.website).host}</>}
          </div>
        )}
        {d.guidelinesUrl && <div>Guidelines: {new URL(d.guidelinesUrl).host}</div>}
        {d.contact && <div>Workers ask: {d.contact}</div>}
        <ul className="space-y-1 border-t border-white/10 pt-3">
          <li>
            Pass mark {r.qualificationPass} of {r.qualificationItems}; minimum accuracy {Math.round(r.minAccuracy * 100)}%
          </li>
          <li>{Math.round(r.batchTtlMs / 60_000)} minutes per batch</li>
          <li>{d.maxBatchesPerWorker === null ? "No limit on batches per worker" : `Up to ${d.maxBatchesPerWorker} per worker`}</li>
          <li>{d.closesAt === null ? "No close date" : `Closes ${closeDate(d.closesAt)}`}</li>
        </ul>
        {d.internalNote && (
          <div className="rounded-xl border-l-2 border-white/30 bg-card/80 px-3 py-2">
            <div className="mb-1 font-sans font-semibold text-[10px] uppercase tracking-wider">Internal note (only you)</div>
            <p className="whitespace-pre-wrap text-white/85">{d.internalNote}</p>
          </div>
        )}
      </div>
    </Panel>
  );
}
