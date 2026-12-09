"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Bar, Btn, Eyebrow } from "~/components/app/kit";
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
 * images and texts 1–9 for the labels; S accepts the model's guess; ← → move; Enter goes on. Large tap targets on mobile. Time per item is measured for the
 * too-fast signal (never shown to the worker as a rule).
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
}: {
  items: ShownItem[];
  taskType: TaskType;
  labelSet: string[];
  instructions: string;
  heading: string;
  submitLabel: string;
  busy?: boolean;
  onSubmit: (answers: Answer[]) => void;
}) {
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
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "arrowright") go(index + 1);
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
  }, [go, index, done, submit, taskType, choose, toggleError, labelSet, item.suggestion]);

  const current = answers[item.id];
  const assisted = items.some((i) => i.suggestion);
  const shortcuts = useMemo(
    () =>
      (taskType === "pairwise" ? "A / B choose · E factual error · ← → move · Enter next" : `${labelSet.map((l, i) => `${i + 1} ${l}`).join(" · ")} · ← → move`) +
      (assisted ? " · S accept the guess" : ""),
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>{heading}</Eyebrow>
          <div className="mt-2 font-display text-4xl tabular leading-none">
            {String(index + 1).padStart(2, "0")} <span className="text-muted-foreground/50">/ {String(items.length).padStart(2, "0")}</span>
          </div>
        </div>
        <div className="max-w-md text-xs leading-relaxed text-muted-foreground">{instructions}</div>
      </div>
      <Bar value={answered} max={items.length} />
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
          <span className="hidden font-sans font-semibold text-[10px] uppercase tracking-wider text-muted-foreground md:inline">{shortcuts}</span>
        </div>
        <Btn tone="primary" onClick={submit} disabled={!done || busy} chevron>
          {busy ? "Submitting" : done ? submitLabel : `${answered} / ${items.length} answered`}
        </Btn>
      </div>
    </div>
  );
}
