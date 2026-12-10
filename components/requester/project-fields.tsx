"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Field, Input, Panel, TextArea, inputClass } from "~/components/app/kit";
import type { FieldsDraft } from "~/components/requester/fields-draft";
import { CATEGORIES, CATEGORY_NAMES, type Category } from "~/server/domain/categories";
import { cn } from "~/lib/utils";

/**
 * The new-project form's extra fields, after the posting forms of work platforms (MTurk, Toloka, Sapien, Dework,
 * Gitcoin, Superteam Earn, LaborX). Two collapsible
 * groups, so the form stays short on a phone; every field has a default.
 */

function Group({ title, note, open, id, children }: { title: string; note: string; open?: boolean; id?: string; children: ReactNode }) {
  return (
    <details id={id} open={open} className="group glass scroll-mt-24 rounded-2xl [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3">
        <span>
          <span className="block font-sans font-semibold text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{title}</span>
          <span className="mt-1 block text-xs text-muted-foreground">{note}</span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform duration-300 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="grid gap-5 border-t border-white/10 p-5">{children}</div>
    </details>
  );
}

function Select({ value, onChange, children, label }: { value: string | number; onChange: (v: string) => void; children: ReactNode; label?: string }) {
  return (
    <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, "appearance-auto")}>
      {children}
    </select>
  );
}

/** `steps` numbers the two groups when they are steps of a longer form (New project: "3 · About the project"). */
export function ProjectFields({ draft, set, steps }: { draft: FieldsDraft; set: (patch: Partial<FieldsDraft>) => void; steps?: { about: number; quality: number } }) {
  return (
    <div className="space-y-4">
      <Group id="step-about" title={`${steps ? `${steps.about} · ` : ""}About the project`} note="What workers see in the task list and on the project page. All optional." open>
        <Field label="One-line summary" hint="Shown in the task list. At most 160 characters.">
          <Input value={draft.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={160} placeholder="e.g. Pick the more helpful of two chatbot answers" />
        </Field>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Category">
            <Select value={draft.category} onChange={(v) => set({ category: v as Category | "" })} label="Category">
              <option value="">Not set</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_NAMES[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tags" hint="Up to 5, separated by commas.">
            <Input value={draft.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="e.g. rlhf, chatbots" />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Organisation">
            <Input value={draft.organization} onChange={(e) => set({ organization: e.target.value })} maxLength={80} placeholder="Your company or team" />
          </Field>
          <Field label="Website">
            <Input value={draft.website} onChange={(e) => set({ website: e.target.value })} inputMode="url" placeholder="https://…" />
          </Field>
        </div>
        <Field label="Guidelines or examples" hint="A link to a document or page with examples of good and bad answers.">
          <Input value={draft.guidelinesUrl} onChange={(e) => set({ guidelinesUrl: e.target.value })} inputMode="url" placeholder="https://…" />
        </Field>
        <Field label="Contact for workers" hint="Where workers can ask questions: an email, a Telegram or X handle.">
          <Input value={draft.contact} onChange={(e) => set({ contact: e.target.value })} maxLength={120} placeholder="e.g. @openlab or team@example.com" />
        </Field>
        <Field label="Internal note" hint="Only you see it: an order number, a reminder.">
          <TextArea value={draft.internalNote} onChange={(e) => set({ internalNote: e.target.value })} maxLength={500} className="min-h-16" />
        </Field>
      </Group>

      <Group id="step-quality" title={`${steps ? `${steps.quality} · ` : ""}Workers, quality and limits`} note="Defaults: 8 of 10 to qualify, 80% accuracy, 30 minutes a batch, public, no end date.">
        <Field label="Languages workers need" hint="Separated by commas. Shown to workers.">
          <Input value={draft.languages} onChange={(e) => set({ languages: e.target.value })} placeholder="e.g. English" />
        </Field>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
          <input type="checkbox" checked={draft.sensitive} onChange={(e) => set({ sensitive: e.target.checked })} className="mt-1 size-5 shrink-0 accent-red-400" />
          <span>
            May contain sensitive content
            <span className="mt-0.5 block text-xs text-muted-foreground">Workers confirm before the qualification test.</span>
          </span>
        </label>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field label="To pass the test">
            <Select value={draft.qualificationPass} onChange={(v) => set({ qualificationPass: Number(v) })} label="Correct answers to pass the test">
              {[6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n} of 10 right
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Minimum accuracy">
            <Select value={draft.minAccuracy} onChange={(v) => set({ minAccuracy: Number(v) })} label="Minimum accuracy">
              {[0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9].map((a) => (
                <option key={a} value={a}>
                  {Math.round(a * 100)}%
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Time per batch">
            <Select value={draft.batchMinutes} onChange={(v) => set({ batchMinutes: Number(v) })} label="Time per batch">
              {[15, 30, 45, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Batches per worker" hint="Leave empty for no limit.">
            <Input value={draft.maxBatches} onChange={(e) => set({ maxBatches: e.target.value })} inputMode="numeric" placeholder="No limit" />
          </Field>
          <Field label="Close date" hint="No new work after it; the rest of the budget is refunded.">
            <Input type="datetime-local" value={draft.closesOn} onChange={(e) => set({ closesOn: e.target.value })} />
          </Field>
        </div>
        <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-sans font-semibold text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Visibility</legend>
          {(
            [
              ["public", "Public", "Listed for every worker."],
              ["unlisted", "Unlisted", "Only people you send the link to."],
            ] as const
          ).map(([v, name, note]) => (
            <label
              key={v}
              className={cn(
                "flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border bg-card/85 p-3 [text-shadow:none]",
                draft.visibility === v ? "border-red-400 bg-red-500/10" : "border-white/10",
              )}
            >
              <input type="radio" name="visibility" value={v} checked={draft.visibility === v} onChange={() => set({ visibility: v })} className="mt-1 size-5 accent-red-400" />
              <span className="text-sm">
                {name}
                <span className="block text-xs text-muted-foreground">{note}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </Group>
    </div>
  );
}
