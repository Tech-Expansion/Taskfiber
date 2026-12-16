"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, HelpCircle, X } from "lucide-react";
import { cn } from "~/lib/utils";

/**
 * TaskFiber's UI kit in the language of the team's "modern-landing-page" template: Audiowide display type in white
 * capitals, red-tinted eyebrows, pill buttons (white with purple text, or white outline) with the template's red neon
 * glow on hover, and dark glass panels over the 3D scene.
 *
 * Audiowide is for large display titles (Display, the logo) and big numbers only; labels, tags, buttons and names are in
 * Geist, which reads faster at small sizes (tester feedback, 2026-12-08). Red is the brand's accent (hover, the current
 * page, eyebrows), never a state: work in progress is sky blue, success and money received are green or white, and red
 * means an error only.
 */

/**
 * The right-hand column of the app pages (node, payout channel, earnings): it stays in view while the main column
 * scrolls, and scrolls on its own when it is taller than the window. Phones stack it as before.
 */
export const stickyAside = "lg:sticky lg:top-24 lg:self-start lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:overscroll-contain";

/**
 * The template's navigation: white capitals that turn red and glow on hover. Here rather than in app-header.tsx, so the
 * landing page can use it without loading the node provider.
 */
export const navLinkClass = "font-sans font-semibold text-xs uppercase tracking-wider transition-all duration-300 hover:text-red-400 hover:glow-red-text";

export function Eyebrow({ children, className, tone = "accent" }: { children: ReactNode; className?: string; tone?: "accent" | "muted" }) {
  return (
    <span className={cn("font-sans text-[11px] font-semibold uppercase tracking-[0.14em]", tone === "accent" ? "text-red-200/90" : "text-muted-foreground", className)}>
      {children}
    </span>
  );
}

export function Display({ children, className, as: As = "h1" }: { children: ReactNode; className?: string; as?: "h1" | "h2" | "h3" }) {
  // The leading goes last: tailwind-merge drops a leading-* that comes before a text-* size (a size sets line height).
  return <As className={cn("font-display uppercase text-white", className, "leading-[1.08]")}>{children}</As>;
}

export function Panel({ children, className, label, right }: { children: ReactNode; className?: string; label?: ReactNode; right?: ReactNode }) {
  return (
    <section className={cn("glass relative rounded-2xl", className)}>
      {(label || right) && (
        <header className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
          {label ? <Eyebrow tone="muted">{label}</Eyebrow> : <span />}
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

/**
 * A Panel, or with `bare` the same content as a section inside another panel (a line above, the label as a heading): how
 * the dashboard puts everything about the node into one card.
 */
export function Block({ bare, label, right, children, className }: { bare?: boolean; label: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  if (!bare)
    return (
      <Panel label={label} right={right} className={className}>
        {children}
      </Panel>
    );
  return (
    <section className={cn("space-y-3 border-t border-white/10 pt-4", className)}>
      <div className="flex items-center justify-between gap-4">
        <Eyebrow tone="muted">{label}</Eyebrow>
        {right}
      </div>
      <div>{children}</div>
    </section>
  );
}

type BtnProps = ComponentProps<"button"> & { tone?: "primary" | "outline" | "ghost" | "danger"; size?: "md" | "sm" | "lg"; chevron?: boolean };

const btnClass = (tone: BtnProps["tone"] = "outline", size: BtnProps["size"] = "md") =>
  cn(
    "group inline-flex items-center justify-center gap-2 rounded-full font-sans font-semibold uppercase tracking-wider transition-all duration-300 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400",
    // Touch targets: 44 px at least (Apple's minimum); the small size keeps 36 px only with a mouse.
    size === "sm" ? "min-h-9 px-4 py-1.5 text-[10px] pointer-coarse:min-h-11" : size === "lg" ? "min-h-12 px-8 py-3.5 text-sm" : "min-h-11 px-6 py-2.5 text-xs",
    tone === "primary" && "bg-primary text-primary-foreground [text-shadow:none] hover:bg-white/90 hover:glow-red",
    tone === "outline" && "border-2 border-white/90 text-white hover:border-red-400 hover:bg-white/10 hover:text-red-400 hover:glow-red",
    tone === "ghost" && "text-muted-foreground hover:text-red-400 hover:glow-red-text",
    tone === "danger" && "border-2 border-destructive/70 text-destructive hover:bg-destructive/10 hover:glow-red",
  );

function Chevron() {
  return <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />;
}

export function Btn({ tone, size, chevron, className, children, ...props }: BtnProps) {
  return (
    <button className={cn(btnClass(tone, size), className)} {...props}>
      {children}
      {chevron && <Chevron />}
    </button>
  );
}

export function BtnLink({ href, tone, size, chevron, className, children }: { href: string; tone?: BtnProps["tone"]; size?: BtnProps["size"]; chevron?: boolean; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(btnClass(tone, size), className)}>
      {children}
      {chevron && <Chevron />}
    </Link>
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-2">
      <Eyebrow tone="muted">{label}</Eyebrow>
      {children}
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </label>
  );
}

// 16 px text on touch screens (a phone held sideways too): iOS Safari zooms the page into any smaller input when it gets
// focus. 14 px only on a wide screen with a mouse.
export const inputClass =
  "min-h-11 w-full rounded-xl border border-white/15 bg-input/80 px-4 py-2.5 text-base text-foreground sm:pointer-fine:text-sm placeholder:text-white/35 outline-none transition-all duration-300 focus:border-red-400 focus:glow-red-soft";

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cn(inputClass, props.className)} />;
}

export function TextArea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={cn(inputClass, "min-h-24 resize-y leading-relaxed", props.className)} />;
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Eyebrow tone="muted">{label}</Eyebrow>
      <div className="font-display text-3xl tabular leading-none text-white">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

export type DotTone = "ok" | "warn" | "bad" | "idle" | "busy";

export function Dot({ tone }: { tone: DotTone }) {
  return (
    <span
      className={cn(
        "inline-block h-2 w-2 shrink-0 rounded-full",
        tone === "ok" && "bg-emerald-400 shadow-[0_0_8px_rgb(52_211_153/0.8)]",
        tone === "warn" && "bg-amber-400",
        tone === "bad" && "bg-rose-500 shadow-[0_0_8px_rgb(244_63_94/0.6)]",
        tone === "idle" && "bg-white/35",
        tone === "busy" && "bg-sky-400 shadow-[0_0_8px_rgb(56_189_248/0.7)] tf-pulse",
      )}
    />
  );
}

export function Tag({ children, tone = "idle", className }: { children: ReactNode; tone?: DotTone; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 font-sans text-[11px] font-medium uppercase tracking-wider text-white/80", className)}>
      <Dot tone={tone} />
      {children}
    </span>
  );
}

export function Notice({ tone = "info", title, children, className }: { tone?: "info" | "warn" | "error" | "ok"; title?: string; children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "rounded-xl border-l-2 bg-card/80 px-4 py-3 text-sm leading-relaxed",
        tone === "info" && "border-white/40 text-muted-foreground",
        tone === "warn" && "border-amber-400 text-amber-100/90",
        tone === "error" && "border-rose-400 text-rose-200",
        tone === "ok" && "border-emerald-400 text-emerald-100/90",
        className,
      )}
    >
      {title && <div className="mb-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-white">{title}</div>}
      {children}
    </div>
  );
}

/** A mono value with a copy button (payment hashes, preimages, invoices). */
export function CopyValue({ value, display, className }: { value: string; display?: string; className?: string }) {
  const [done, setDone] = useState(false);
  const copy = useCallback(() => {
    void navigator.clipboard?.writeText(value).then(() => {
      setDone(true);
      setTimeout(() => setDone(false), 1_200);
    });
  }, [value]);
  return (
    <button
      type="button"
      onClick={copy}
      title="Copy"
      // On touch screens the tap area grows to 44 px without moving the layout (negative margins).
      className={cn("group inline-flex max-w-full items-center gap-2 font-mono text-xs text-white/90 transition-colors hover:text-red-300 pointer-coarse:-my-3 pointer-coarse:min-h-11", className)}
    >
      <span className="truncate">{display ?? value}</span>
      {done ? <Check className="size-3 shrink-0 text-emerald-400" /> : <Copy className="size-3 shrink-0 opacity-50 group-hover:opacity-100" />}
    </button>
  );
}

/** A progress bar. `brand` is the red accent (a budget spent); `neutral` is white, for progress that is not a state. */
export function Bar({ value, max, className, tone = "brand" }: { value: number; max: number; className?: string; tone?: "brand" | "neutral" }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-white/10", className)}>
      <div className={cn("h-full rounded-full transition-[width] duration-700", tone === "brand" ? "bg-red-400 glow-red-soft" : "bg-white/75")} style={{ width: `${p}%` }} />
    </div>
  );
}

/**
 * A state as a filled badge (qualified, blocked, live…), so it stands apart from plain labels and figures. The tone
 * colours the fill as well as the dot.
 */
export function StatusBadge({ children, tone = "idle", className }: { children: ReactNode; tone?: DotTone; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-md border px-2.5 py-1 font-sans text-xs font-semibold",
        tone === "ok" && "border-emerald-400/35 bg-emerald-400/12 text-emerald-200",
        tone === "warn" && "border-amber-400/35 bg-amber-400/12 text-amber-100",
        tone === "bad" && "border-rose-400/40 bg-rose-500/12 text-rose-200",
        tone === "busy" && "border-sky-400/35 bg-sky-400/12 text-sky-100",
        tone === "idle" && "border-white/15 bg-white/5 text-white/80",
        className,
      )}
    >
      <Dot tone={tone} />
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-sky-400 border-t-transparent", className)} aria-label="Loading" />;
}

/** Polls `load` every `ms` while mounted (and once at once); `reload` asks for a fresh read now. */
export function usePoll<T>(load: () => Promise<T>, ms: number, deps: unknown[] = []): { data: T | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      try {
        const d = await loadRef.current();
        if (!stop) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      }
      if (!stop) timer = setTimeout(run, ms);
    };
    void run();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, tick, ...deps]);
  return { data, error, reload: () => setTick((t) => t + 1) };
}

const noSubscribe = () => () => undefined;

/**
 * False on the server and while the page hydrates, true after. For what only the browser knows at once, such as whether
 * this browser holds a node key (read from localStorage on the first client render): rendering it before hydration made
 * the client's HTML differ from the server's (React's hydration error, seen 2026-12-09).
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/**
 * A "?" that opens a short explanation on click (or tap), so panels show one line and the details stay one click away.
 * The note is placed against the window, under the "?", so a scrolling
 * column (the sticky sidebar) cannot clip it. Escape, a click elsewhere, scrolling or resizing closes it.
 */
export function Help({ children, label = "What is this?", className }: { children: ReactNode; label?: string; className?: string; align?: "left" | "right" }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = at !== null;
  useEffect(() => {
    if (!open) return;
    const close = () => setAt(null);
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const toggle = () => {
    if (open || !button.current) return setAt(null);
    const r = button.current.getBoundingClientRect();
    const width = Math.min(256, window.innerWidth - 16);
    setAt({ left: Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8), top: r.bottom + 6 });
  };
  return (
    <span ref={box} className={cn("relative inline-flex align-middle", className)}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggle();
        }}
        className="-m-2 inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-white pointer-coarse:size-11 pointer-coarse:-m-3.5"
      >
        <HelpCircle className="size-3.5" aria-hidden="true" />
      </button>
      {at && (
        <span
          role="note"
          style={{ left: at.left, top: at.top, width: Math.min(256, window.innerWidth - 16) }}
          className="fixed z-[60] block rounded-xl border border-white/15 bg-card p-3 text-left font-sans text-xs font-normal normal-case leading-relaxed tracking-normal text-white/85 shadow-xl shadow-black/40 [text-shadow:none]"
        >
          {children}
        </span>
      )}
    </span>
  );
}

/** One page of a list, and the page count; the page is clamped when the list shrinks. */
export function usePaged<T>(items: T[] | null | undefined, size: number): { rows: T[]; page: number; pages: number; setPage: (p: number) => void; total: number } {
  const [page, setPage] = useState(1);
  const list = items ?? [];
  const pages = Math.max(1, Math.ceil(list.length / size));
  const at = Math.min(page, pages);
  return { rows: list.slice((at - 1) * size, at * size), page: at, pages, setPage, total: list.length };
}

/** Previous / page x of y / next, under a paged list. Hidden when everything fits on one page. */
export function Pager({ page, pages, onPage, className }: { page: number; pages: number; onPage: (p: number) => void; className?: string }) {
  if (pages <= 1) return null;
  const btn = "inline-flex min-h-9 min-w-9 items-center justify-center rounded-full border border-white/15 text-white/80 transition-colors hover:border-white/35 hover:text-white disabled:opacity-35 disabled:pointer-events-none pointer-coarse:min-h-11 pointer-coarse:min-w-11";
  return (
    <nav aria-label="Pages" className={cn("flex items-center justify-between gap-3 pt-3", className)}>
      <button type="button" className={btn} onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
        <ChevronLeft className="size-4" aria-hidden="true" />
      </button>
      <span className="text-xs text-muted-foreground tabular">
        Page <span className="text-white">{page}</span> of {pages}
      </span>
      <button type="button" className={btn} onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page">
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>
    </nav>
  );
}

/** Pills to pick one of a few options (a filter or a tab), each with an optional count. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors pointer-coarse:min-h-11",
            value === o.value ? "border-white/40 bg-white/10 text-white" : "border-white/12 text-muted-foreground hover:border-white/25 hover:text-white",
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="tabular text-[11px] opacity-70">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A plain select in the kit's look, for sorting and the longer filters. */
export function Select({ value, onChange, label, children, className }: { value: string; onChange: (v: string) => void; label: string; children: ReactNode; className?: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn("min-h-9 rounded-full border border-white/15 bg-card px-3.5 text-xs text-white outline-none transition-colors hover:border-white/30 focus:border-red-400 pointer-coarse:min-h-11", className)}
    >
      {children}
    </select>
  );
}

/**
 * A modal dialog on the browser's own <dialog> (showModal): the page behind is inert and focus stays inside, Escape and a
 * click on the backdrop close it. Not Radix's dialog: its scroll lock sets overflow: hidden on <body>, which makes body a
 * scroll container and unsticks every sticky element behind it (LESSONS N9; the API page's sidebar vanished, 2026-12-09).
 */
export function Modal({ open, onClose, title, children, className }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label={typeof title === "string" ? title : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        "m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-white/15 bg-card p-0 text-white shadow-2xl shadow-black/50 [text-shadow:none] backdrop:bg-black/55 backdrop:backdrop-blur-[2px]",
        className,
      )}
    >
      {open && (
        <div className="max-h-[calc(100dvh-2rem)] min-w-0 overflow-y-auto p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            <button type="button" aria-label="Close" onClick={onClose} className="-m-2 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-white/10 hover:text-white">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
