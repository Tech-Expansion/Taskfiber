"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { BitmapChevron } from "~/components/signal/bitmap-chevron";
import { cn } from "~/lib/utils";

/**
 * TaskFiber's UI kit in the template's editorial language: mono uppercase micro-labels with wide tracking, Bebas Neue
 * display type, hairline borders, square corners, one orange accent.
 */

export function Eyebrow({ children, className, tone = "accent" }: { children: ReactNode; className?: string; tone?: "accent" | "muted" }) {
  return (
    <span className={cn("font-mono text-[10px] uppercase tracking-[0.3em]", tone === "accent" ? "text-accent" : "text-muted-foreground", className)}>
      {children}
    </span>
  );
}

export function Display({ children, className, as: As = "h1" }: { children: ReactNode; className?: string; as?: "h1" | "h2" | "h3" }) {
  return <As className={cn("font-display tracking-tight leading-none", className)}>{children}</As>;
}

export function Panel({ children, className, label, right }: { children: ReactNode; className?: string; label?: ReactNode; right?: ReactNode }) {
  return (
    <section className={cn("relative border border-border/60 bg-card/50 backdrop-blur-sm", className)}>
      {(label || right) && (
        <header className="flex items-center justify-between gap-4 border-b border-border/60 px-5 py-3">
          {label ? <Eyebrow tone="muted">{label}</Eyebrow> : <span />}
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

type BtnProps = ComponentProps<"button"> & { tone?: "primary" | "outline" | "ghost" | "danger"; size?: "md" | "sm" | "lg"; chevron?: boolean };

const btnClass = (tone: BtnProps["tone"] = "outline", size: BtnProps["size"] = "md") =>
  cn(
    "group inline-flex items-center justify-center gap-3 font-mono uppercase tracking-widest transition-all duration-200 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent",
    size === "sm" ? "px-3 py-1.5 text-[10px]" : size === "lg" ? "px-7 py-4 text-xs" : "px-5 py-2.5 text-[11px]",
    tone === "primary" && "border border-accent bg-accent text-accent-foreground hover:bg-accent/85",
    tone === "outline" && "border border-foreground/20 text-foreground hover:border-accent hover:text-accent",
    tone === "ghost" && "text-muted-foreground hover:text-foreground",
    tone === "danger" && "border border-destructive/60 text-destructive hover:bg-destructive/10",
  );

export function Btn({ tone, size, chevron, className, children, ...props }: BtnProps) {
  return (
    <button className={cn(btnClass(tone, size), className)} {...props}>
      {children}
      {chevron && <BitmapChevron className="transition-transform duration-[400ms] ease-in-out group-hover:rotate-45" />}
    </button>
  );
}

export function BtnLink({ href, tone, size, chevron, className, children }: { href: string; tone?: BtnProps["tone"]; size?: BtnProps["size"]; chevron?: boolean; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(btnClass(tone, size), className)}>
      {children}
      {chevron && <BitmapChevron className="transition-transform duration-[400ms] ease-in-out group-hover:rotate-45" />}
    </Link>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-2">
      <Eyebrow tone="muted">{label}</Eyebrow>
      {children}
      {hint && <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">{hint}</p>}
    </label>
  );
}

export const inputClass =
  "w-full border border-border bg-input/60 px-3 py-2.5 font-mono text-sm text-foreground placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-accent";

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cn(inputClass, props.className)} />;
}

export function TextArea(props: ComponentProps<"textarea">) {
  return <textarea {...props} className={cn(inputClass, "min-h-24 resize-y leading-relaxed", props.className)} />;
}

export function Stat({ label, value, sub, accent }: { label: string; value: ReactNode; sub?: ReactNode; accent?: boolean }) {
  return (
    <div className="space-y-1">
      <Eyebrow tone="muted">{label}</Eyebrow>
      <div className={cn("font-display text-4xl tabular leading-none", accent && "text-accent")}>{value}</div>
      {sub && <div className="font-mono text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

export type DotTone = "ok" | "warn" | "bad" | "idle" | "busy";

export function Dot({ tone }: { tone: DotTone }) {
  return (
    <span
      className={cn(
        "inline-block h-1.5 w-1.5 rounded-full",
        tone === "ok" && "bg-emerald-400",
        tone === "warn" && "bg-amber-400",
        tone === "bad" && "bg-destructive",
        tone === "idle" && "bg-muted-foreground/50",
        tone === "busy" && "bg-accent tf-pulse",
      )}
    />
  );
}

export function Tag({ children, tone = "idle", className }: { children: ReactNode; tone?: DotTone; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 border border-border px-2 py-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground", className)}>
      <Dot tone={tone} />
      {children}
    </span>
  );
}

export function Notice({ tone = "info", title, children, className }: { tone?: "info" | "warn" | "error" | "ok"; title?: string; children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "border-l-2 bg-card/60 px-4 py-3 font-mono text-xs leading-relaxed",
        tone === "info" && "border-foreground/30 text-muted-foreground",
        tone === "warn" && "border-amber-400 text-amber-100/90",
        tone === "error" && "border-destructive text-red-200",
        tone === "ok" && "border-emerald-400 text-emerald-100/90",
        className,
      )}
    >
      {title && <div className="mb-1 uppercase tracking-widest text-[10px] text-foreground">{title}</div>}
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
    <button type="button" onClick={copy} title="Copy" className={cn("group inline-flex max-w-full items-center gap-2 font-mono text-xs text-foreground/90 hover:text-accent", className)}>
      <span className="truncate">{display ?? value}</span>
      {done ? <Check className="size-3 shrink-0 text-emerald-400" /> : <Copy className="size-3 shrink-0 opacity-50 group-hover:opacity-100" />}
    </button>
  );
}

export function Bar({ value, max, className }: { value: number; max: number; className?: string }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={cn("h-1 w-full bg-secondary", className)}>
      <div className="h-full bg-accent transition-[width] duration-700" style={{ width: `${p}%` }} />
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block h-3 w-3 animate-spin border border-accent border-t-transparent", className)} aria-label="Loading" />;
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
