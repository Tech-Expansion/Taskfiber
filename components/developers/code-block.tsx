"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "~/lib/utils";

/** A code sample that scrolls sideways on its own (never the page) and copies with one tap. */
export function CodeBlock({ code, label, className }: { code: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1_200);
    });
  return (
    <div className={cn("relative min-w-0 rounded-xl border border-white/10 bg-[var(--code-bg)]", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-white/10 py-1 pl-4 pr-1">
        <span className="font-mono text-[11px] text-white/55">{label ?? "shell"}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[11px] text-white/70 transition-colors hover:text-red-300 pointer-coarse:min-h-11"
        >
          {copied ? <Check className="size-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre tabIndex={0} className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-white/90 focus-visible:outline-2 focus-visible:outline-red-400">
        <code>{code}</code>
      </pre>
    </div>
  );
}
