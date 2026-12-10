"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Keyboard, Timer } from "lucide-react";
import { Bar, Btn, Eyebrow, Modal } from "~/components/app/kit";
import { cn } from "~/lib/utils";
import type { TaskType } from "~/server/domain/categories";

export interface ShownItem {
  id: string;
  payload: { prompt?: string; responseA?: string; responseB?: string; image?: string; caption?: string; text?: string; context?: string };
  /** The requester's model's guess, when the project has suggestions (on check items it is the server's, sometimes wrong). */
  suggestion?: string;
}

export interface Answer {
  itemId: string;
  value: string;
  extra?: Record<string, string> | null;
  ms: number;
}

/**
 * Labels a list of items one at a time. Keyboard: pairwise A/B (or 1/2), E toggles "contains a factual error";
 * images and texts 1–9 for the labels; S accepts the model's guess; ← → move; Enter goes on; I opens the instructions
 * and ? the list of keys. Large tap targets on mobile. Time per item is measured for the too-fast signal (never shown to
 * the worker as a rule).
 *
 * Laid out like the big labelling tools (Labelbox, Label Studio, MTurk): a bar with the place in the
 * batch, the time left and the instructions; a strip of every item to jump between them; the instructions open by
 * themselves the first time on a project, and the shortcut sheet opens with ?.
 */
export function Labeler({
  items,
  taskType,
  labelSet,
  instructions,
  heading,
  submitLabel,
  busy,
  onSubmit,
  expiresAt,
  instructionsKey,
  keyboard = true,
}: {
  items: ShownItem[];
  taskType: TaskType;
  labelSet: string[];
  instructions: string;
  heading: string;
  submitLabel: string;
  busy?: boolean;
  onSubmit: (answers: Answer[]) => void;
  /** When the batch expires (ms): shows a countdown. Left out for the qualification test, which has no time limit. */
  expiresAt?: number;
  /** Opens the instructions by themselves the first time this key is seen in this browser (one per project). */
  instructionsKey?: string;
  /** False inside another dialog (New project's preview), where the page's keys do not reach the labeler. */
  keyboard?: boolean;
}) {
  const [showHelp, setShowHelp] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const left = useTimeLeft(expiresAt);
  useEffect(() => {
    if (!instructionsKey) return;
    try {
      if (!localStorage.getItem(`tf-instructions:${instructionsKey}`)) setShowHelp(true);
    } catch {
      // Private mode: no memory of having read them, so they are simply not opened by themselves.
    }
  }, [instructionsKey]);
  const closeHelp = () => {
    setShowHelp(false);
    try {
      if (instructionsKey) localStorage.setItem(`tf-instructions:${instructionsKey}`, "1");
    } catch {
      // As above.
    }
  };
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, { value: string; extra?: Record<string, string>; ms: number }>>({});
  const shownAt = useRef(Date.now());
  const item = items[index]!;
  const done = items.every((i) => answers[i.id]?.value);
  const answered = items.filter((i) => answers[i.id]?.value).length;

  const leave = useCallback(() => {
    const spent = Date.now() - shownAt.current;
    shownAt.current = Date.now();
    return spent;
  }, []);

  const go = useCallback(
    (to: number) => {
      if (to < 0 || to >= items.length) return;
      const spent = leave();
      setAnswers((a) => (a[item.id] ? { ...a, [item.id]: { ...a[item.id]!, ms: a[item.id]!.ms + spent } } : a));
      setIndex(to);
    },
    [items.length, leave, item.id],
  );

  const choose = useCallback(
    (value: string) => {
      const spent = leave();
      setAnswers((a) => ({ ...a, [item.id]: { value, extra: a[item.id]?.extra, ms: (a[item.id]?.ms ?? 0) + spent } }));
      if (index < items.length - 1) setTimeout(() => setIndex((i) => Math.min(i + 1, items.length - 1)), 120);
    },
    [item.id, index, items.length, leave],
  );

  const toggleError = useCallback(() => {
    setAnswers((a) => {
      const cur = a[item.id];
      const next = cur?.extra?.factualError === "yes" ? "no" : cur?.extra?.factualError === "no" ? undefined : "yes";
      const extra = next ? { factualError: next } : undefined;
      return { ...a, [item.id]: { value: cur?.value ?? "", extra, ms: cur?.ms ?? 0 } };
    });
  }, [item.id]);

  const submit = useCallback(() => {
    if (!done || busy) return;
    const spent = leave();
    const list = items.map((i) => {
      const a = answers[i.id]!;
      return { itemId: i.id, value: a.value, extra: a.extra ?? null, ms: a.ms + (i.id === item.id ? spent : 0) };
    });
    onSubmit(list);
  }, [done, busy, leave, items, answers, item.id, onSubmit]);

  useEffect(() => {
    if (!keyboard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "?") {
        setShowKeys((s) => !s);
        e.preventDefault();
        return;
      }
      // While the instructions or the shortcut sheet are open, the keys belong to the dialog (Escape closes it).
      if (document.querySelector("dialog[open]")) return;
      if (k === "i") setShowHelp(true);
      else if (k === "arrowright") go(index + 1);
      else if (k === "arrowleft") go(index - 1);
      else if (k === "enter") {
        if (done) submit();
        else go(index + 1);
      } else if (taskType === "pairwise" && (k === "a" || k === "1")) choose("A");
      else if (taskType === "pairwise" && (k === "b" || k === "2")) choose("B");
      else if (taskType === "pairwise" && k === "e") toggleError();
      else if (taskType !== "pairwise" && /^[1-9]$/.test(k) && labelSet[Number(k) - 1]) choose(labelSet[Number(k) - 1]!);
      else if (k === "s" && item.suggestion) choose(item.suggestion);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keyboard, go, index, done, submit, taskType, choose, toggleError, labelSet, item.suggestion]);

  const current = answers[item.id];
  const assisted = items.some((i) => i.suggestion);
  const shortcuts = useMemo<[string, string][]>(
    () => [
      ...(taskType === "pairwise"
        ? ([
            ["A or 1", "Response A is better"],
            ["B or 2", "Response B is better"],
            ["E", "Contains a factual error: yes, no, not answered"],
          ] as [string, string][])
        : labelSet.slice(0, 9).map((l, i): [string, string] => [String(i + 1), l])),
      ...(assisted ? ([["S", "Accept the model's guess"]] as [string, string][]) : []),
      ["← →", "Previous and next item"],
      ["Enter", "Next item; submits once every item is answered"],
      ["I", "Instructions"],
      ["?", "This list"],
    ],
    [taskType, labelSet, assisted],
  );
  // Sits on the option's top border, so it takes no width from the label (long labels on a phone). Last in the button,
  // so the button's accessible name starts with the label ("neutral 3 Model's guess").
  const guessTag = (
    <span className="absolute -top-2.5 right-3 rounded-md border border-dashed border-sky-300/70 bg-background px-1.5 py-0.5 font-sans font-semibold text-[10px] uppercase tracking-wider text-sky-200">
      Model&apos;s guess
    </span>
  );

  return (
    <div className="space-y-6 tf-in" data-item-id={item.id} data-answered={answered}>
      <div className="space-y-3 rounded-xl border border-white/10 bg-card/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="min-w-0 text-sm font-medium text-white">{heading}</span>
          <span className="ml-auto text-sm tabular text-white" aria-label={`Item ${index + 1} of ${items.length}`}>
            {index + 1} <span className="text-muted-foreground">/ {items.length}</span>
          </span>
          {left !== null && (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs tabular",
                left <= 0 ? "border-rose-400/50 text-rose-200" : left < 5 * 60_000 ? "border-amber-400/50 text-amber-200" : "border-white/15 text-white/85",
              )}
              data-time-left={Math.max(0, Math.round(left / 1000))}
            >
              <Timer className="size-3.5" aria-hidden="true" />
              {left <= 0 ? "Time is up: get a new batch" : `${clock(left)} left`}
            </span>
          )}
          <button type="button" onClick={() => setShowHelp(true)} className={barButton} aria-keyshortcuts="I">
            <BookOpen className="size-3.5" aria-hidden="true" /> Instructions <Key>I</Key>
          </button>
          <button type="button" onClick={() => setShowKeys(true)} className={cn(barButton, keyboard ? "hidden pointer-fine:inline-flex" : "hidden")} aria-keyshortcuts="?">
            <Keyboard className="size-3.5" aria-hidden="true" /> Shortcuts <Key>?</Key>
          </button>
        </div>
        <Bar value={answered} max={items.length} />
        {/* Every item of the batch: answered, the current one, still open. A click jumps to it. Not on phones, where it
            would push the item below the fold; "4 / 20" and the bar say the same there. */}
        <div className="hidden flex-wrap gap-1 md:flex" aria-label="Items">
          {items.map((it, i) => (
            <button
              key={it.id}
              type="button"
              onClick={() => go(i)}
              aria-label={`Item ${i + 1}${answers[it.id]?.value ? ", answered" : ""}`}
              aria-current={i === index ? "step" : undefined}
              className={cn(
                "size-6 rounded-md border text-[11px] tabular transition-colors",
                i === index ? "border-red-400 text-white" : answers[it.id]?.value ? "border-transparent bg-white/20 text-white" : "border-white/15 text-muted-foreground hover:border-white/35",
              )}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>
      {item.suggestion && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-sky-300/50 bg-sky-400/5 px-4 py-3" data-suggestion={item.suggestion}>
          <span className="text-sm">
            The requester&apos;s model guesses <strong className="font-sans font-semibold uppercase tracking-wide">{taskType === "pairwise" ? `Response ${item.suggestion}` : item.suggestion}</strong>. Check it: some guesses are wrong.
          </span>
          <Btn size="sm" onClick={() => choose(item.suggestion!)} aria-keyshortcuts="S">
            Accept <span className="ml-1 rounded border border-white/30 px-1 text-[10px]">S</span>
          </Btn>
        </div>
      )}

      {taskType === "pairwise" ? (
        <div className="space-y-4">
          <div className="glass rounded-2xl p-5">
            <Eyebrow tone="muted">Prompt</Eyebrow>
            <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed">{item.payload.prompt}</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {(["A", "B"] as const).map((side) => {
              const text = side === "A" ? item.payload.responseA : item.payload.responseB;
              const picked = current?.value === side;
              return (
                <button
                  key={side}
                  type="button"
                  onClick={() => choose(side)}
                  className={cn(
                    "group relative flex flex-col rounded-2xl border bg-card/85 p-5 text-left backdrop-blur-md transition-all duration-300 [text-shadow:none]",
                    picked ? "border-red-400 bg-red-500/10 glow-red-soft" : "border-white/10 hover:border-red-400/60",
                  )}
                >
                  <span className="flex items-center justify-between">
                    <span className={cn("font-sans font-semibold text-2xl", picked ? "text-accent" : "text-foreground")}>Response {side}</span>
                    <span className="border border-white/15 px-2 py-0.5 text-xs text-muted-foreground rounded-lg">{side}</span>
                  </span>
                  <span className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{text}</span>
                  {item.suggestion === side && guessTag}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={toggleError}
            className="inline-flex min-h-11 items-center gap-3 text-left font-sans font-semibold text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground"
          >
            <span className="border border-white/15 px-2 py-0.5 text-[10px] rounded-lg">E</span>
            Contains a factual error?{" "}
            <span className={cn(current?.extra?.factualError ? "text-accent" : "")}>{current?.extra?.factualError ?? "not answered (optional)"}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {taskType === "text" ? (
            <div className="glass rounded-2xl p-5">
              {item.payload.context && <Eyebrow tone="muted">{item.payload.context}</Eyebrow>}
              <p className={cn("whitespace-pre-wrap text-lg leading-relaxed", item.payload.context && "mt-3")}>{item.payload.text}</p>
            </div>
          ) : (
            <>
              <div className="glass rounded-2xl flex justify-center p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {/* Shorter on phones, so the answers fit on the same screen as the picture. */}
                <img src={item.payload.image} alt={item.payload.caption ?? "Item to classify"} className="max-h-[36vh] w-auto object-contain sm:max-h-[52vh]" />
              </div>
              {item.payload.caption && <p className="text-xs text-muted-foreground">{item.payload.caption}</p>}
            </>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {labelSet.map((label, i) => {
              const picked = current?.value === label;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => choose(label)}
                  className={cn(
                    "relative flex min-h-14 items-center justify-between gap-2 rounded-xl border bg-card/85 px-4 py-4 text-left backdrop-blur-md transition-all duration-300 [text-shadow:none]",
                    picked ? "border-red-400 bg-red-500/10 text-red-300 glow-red-soft" : "border-white/10 hover:border-red-400/60",
                  )}
                >
                  <span className="min-w-0 break-words font-sans font-semibold text-lg uppercase sm:text-xl">{label}</span>
                  {i < 9 && <span className="text-xs text-muted-foreground">{i + 1}</span>}
                  {item.suggestion === label && guessTag}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/*
        On touch screens (a phone held either way) the controls stay at the bottom of the screen, above the home bar, so
        Submit is always one tap away. On a wide screen with a mouse they sit under the item.
      */}
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-background/85 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md md:-mx-8 md:px-8 md:pointer-fine:static md:pointer-fine:mx-0 md:pointer-fine:gap-4 md:pointer-fine:bg-transparent md:pointer-fine:px-0 md:pointer-fine:pb-0 md:pointer-fine:pt-5 md:pointer-fine:backdrop-blur-none">
        <div className="flex items-center gap-2">
          <Btn size="sm" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous">
            <ArrowLeft className="size-3" />
          </Btn>
          <Btn size="sm" onClick={() => go(index + 1)} disabled={index === items.length - 1} aria-label="Next">
            <ArrowRight className="size-3" />
          </Btn>
          <span className={cn("hidden text-xs text-muted-foreground", keyboard && "pointer-fine:md:inline")}>
            Press <Key>?</Key> for shortcuts
          </span>
        </div>
        <Btn tone="primary" onClick={submit} disabled={!done || busy} chevron>
          {busy ? "Submitting" : done ? submitLabel : `${answered} / ${items.length} answered`}
        </Btn>
      </div>

      <Modal open={showHelp} onClose={closeHelp} title="Instructions">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/90">{instructions}</p>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Some items are hidden checks with known answers. Get them right and keep your accuracy at 80% or more, and the batch is paid. Open this again with{" "}
          <Key>I</Key>.
        </p>
        <div className="mt-5 flex justify-end">
          <Btn tone="primary" size="sm" onClick={closeHelp}>
            Start labelling
          </Btn>
        </div>
      </Modal>
      <Modal open={showKeys} onClose={() => setShowKeys(false)} title="Keyboard shortcuts">
        <dl className="divide-y divide-white/10">
          {shortcuts.map(([k, what]) => (
            <div key={k} className="flex items-center justify-between gap-6 py-2 text-sm">
              <dt className="text-white/90">{what}</dt>
              <dd>
                <Key>{k}</Key>
              </dd>
            </div>
          ))}
        </dl>
      </Modal>
    </div>
  );
}

const barButton =
  "inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/15 px-2.5 text-xs text-white/85 transition-colors hover:border-white/35 hover:text-white pointer-coarse:min-h-10";

/** A key as printed on a keycap. */
function Key({ children }: { children: string }) {
  return <kbd className="rounded border border-white/25 border-b-2 px-1.5 py-px font-mono text-[11px] text-white/90">{children}</kbd>;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Milliseconds until `expiresAt`, updated every second; null when there is no deadline. */
function useTimeLeft(expiresAt: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expiresAt === undefined) return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [expiresAt]);
  return expiresAt === undefined ? null : expiresAt - now;
}
