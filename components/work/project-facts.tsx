import { CalendarClock, ExternalLink, Languages, MessageCircle, ShieldAlert } from "lucide-react";
import { Fragment } from "react";
import { Bar, Panel, StatusBadge } from "~/components/app/kit";
import type { ProjectDetailsView, WorkerProject } from "~/components/work/worker-side";
import { CATEGORY_NAMES } from "~/server/domain/categories";

/** "20 Dec, 18:00" in the visitor's time zone. */
export const closeDate = (ms: number) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * A project card's facts, each kind with its own look so a card scans fast (tester feedback, 2026-12-08): states are
 * badges (ProjectFlags), the project's progress is a bar with its numbers (ProjectProgress), and what the project is
 * about (category, languages, close date, tags) is quiet text (ProjectMeta).
 */
export function ProjectFlags({ details }: { details: ProjectDetailsView }) {
  return details.sensitive ? <StatusBadge tone="warn">Sensitive content</StatusBadge> : null;
}

export function ProjectMeta({ details }: { details: ProjectDetailsView }) {
  const parts = [
    details.category ? <span className="font-medium text-white/80">{CATEGORY_NAMES[details.category]}</span> : null,
    details.languages.length > 0 ? <span>{details.languages.join(", ")}</span> : null,
    details.closesAt !== null ? <span>Closes {closeDate(details.closesAt)}</span> : null,
  ].filter(Boolean);
  if (parts.length === 0 && details.tags.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <span aria-hidden="true">·</span>}
          {p}
        </Fragment>
      ))}
      {details.tags.map((t) => (
        <span key={t}>#{t}</span>
      ))}
    </div>
  );
}

/** How far the project is (real items with their final label, of all), and how many are left for this worker. */
export function ProjectProgress({ progress, itemsForYou, className }: { progress: WorkerProject["progress"]; itemsForYou: number; className?: string }) {
  return (
    <div className={className} data-project-progress={`${progress.done}/${progress.total}`}>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <span className="font-medium text-white tabular">{progress.done}</span> of {progress.total} items done
        </span>
        <span>
          <span className="font-medium text-white tabular">{itemsForYou}</span> {itemsForYou === 1 ? "item" : "items"} left for you
        </span>
      </div>
      <Bar tone="neutral" value={progress.done} max={progress.total} />
    </div>
  );
}

/** The project page's "About" panel: who posts it, where to read more and ask, and the rules they set. */
export function ProjectAbout({ project }: { project: WorkerProject }) {
  const d = project.details;
  const r = project.rules;
  return (
    <Panel label="About this project">
      <div className="space-y-4 text-sm">
        {d.summary && <p className="leading-relaxed text-white/90">{d.summary}</p>}
        <div className="space-y-2 text-xs text-muted-foreground">
          <div>
            Posted by <span className="text-white">{d.organization || project.requester.name}</span>
            {d.website && (
              <>
                {" · "}
                <a href={d.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-red-200 underline-offset-2 hover:underline">
                  {new URL(d.website).host} <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </>
            )}
          </div>
          {d.guidelinesUrl && (
            <a href={d.guidelinesUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-red-200 underline-offset-2 hover:underline">
              <ExternalLink className="size-4" aria-hidden="true" /> Guidelines and examples
            </a>
          )}
          {d.contact && (
            <div className="flex items-center gap-2">
              <MessageCircle className="size-4" aria-hidden="true" /> Questions: <span className="text-white">{d.contact}</span>
            </div>
          )}
          {d.languages.length > 0 && (
            <div className="flex items-center gap-2">
              <Languages className="size-4" aria-hidden="true" /> {d.languages.join(", ")}
            </div>
          )}
          {d.sensitive && (
            <div className="flex items-center gap-2 text-amber-200">
              <ShieldAlert className="size-4" aria-hidden="true" /> May contain sensitive content
            </div>
          )}
          {d.closesAt !== null && (
            <div className="flex items-center gap-2">
              <CalendarClock className="size-4" aria-hidden="true" /> No new work after {closeDate(d.closesAt)}
            </div>
          )}
        </div>
        <ul className="grid grid-cols-1 gap-1.5 border-t border-white/10 pt-3 text-xs text-muted-foreground sm:grid-cols-2">
          <li>
            Qualify with {r.qualificationPass} of {r.qualificationItems} right
          </li>
          <li>Keep accuracy at {Math.round(r.minAccuracy * 100)}% or more</li>
          <li>{r.batchMinutes} minutes for each batch</li>
          <li>{d.maxBatchesPerWorker === null ? "No limit on batches" : `Up to ${d.maxBatchesPerWorker} batch${d.maxBatchesPerWorker === 1 ? "" : "es"} per worker`}</li>
          {r.suggestions && (
            <li className="sm:col-span-2">
              Each item shows the requester&apos;s model&apos;s guess. Some guesses on the hidden check items are wrong on purpose: check before you accept.
            </li>
          )}
        </ul>
      </div>
    </Panel>
  );
}
