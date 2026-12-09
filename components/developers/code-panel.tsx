"use client";

import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import { LANGS, type Lang } from "./snippets";

/**
 * The API reference's code panels: dark in both themes, as Stripe's are on its light page, so code always reads the same.
 * Their colours are literal (not the white-based utilities, which turn to ink in the CKB theme). A light touch of
 * highlighting: strings, numbers, keywords and comments.
 */
// Comments start a line or follow a space, so the "//" of "https://" stays part of the URL.
const TOKEN = /((?:^|(?<=\s))\/\/[^\n]*|(?:^|(?<=\s))#[^\n{]*$|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|\b(?:const|await|import|from|export|function|return|if|print|true|false|null|True|False|None)\b|(?<![\w:/.-])-?\d+(?:\.\d+)?\b)/gm;

function highlight(code: string, json: boolean): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    const t = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(code.slice(last, at));
    let cls = "text-[#c9a7ff]";
    if (t.startsWith("//") || t.startsWith("#")) cls = "text-[#7d8499]";
    else if (/^["'`]/.test(t)) cls = json && code.slice(at + t.length).trimStart().startsWith(":") ? "text-[#8cc8ff]" : "text-[#9be3b4]";
    else if (/^-?\d/.test(t)) cls = "text-[#f5c07a]";
    out.push(
      <span key={at} className={cls}>
        {t}
      </span>,
    );
    last = at + t.length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label="Copy"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1_200);
        })
      }
      className="inline-flex size-8 items-center justify-center rounded-md text-[#9aa1b5] transition-colors hover:bg-[#ffffff12] hover:text-[#eef0f6] pointer-coarse:size-11"
    >
      {done ? <Check className="size-3.5 text-[#6ee7b7]" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
    </button>
  );
}

function Frame({ head, code, json = false, className }: { head: ReactNode; code: string; json?: boolean; className?: string }) {
  return (
    <div className={cn("min-w-0 overflow-hidden rounded-xl border border-[#2a2f45] bg-[#11141f] shadow-lg shadow-black/20 [text-shadow:none]", className)}>
      <div className="flex min-h-10 items-center justify-between gap-2 border-b border-[#2a2f45] bg-[#171b29] pl-3 pr-1">
        {head}
        <CopyButton text={code} />
      </div>
      {/* Long lines wrap (an invoice, a message): nothing is cut off at the panel's edge. */}
      <pre tabIndex={0} className="max-h-[30rem] overflow-y-auto whitespace-pre-wrap p-4 font-mono text-[12.5px] leading-relaxed text-[#dfe3ee] [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-[#8cc8ff]">
        <code>{highlight(code, json)}</code>
      </pre>
    </div>
  );
}

/** A request in the chosen language; the choice is shared by every panel on the page. */
export function RequestPanel({ title, code, lang, onLang }: { title: ReactNode; code: (lang: Lang) => string; lang: Lang; onLang: (l: Lang) => void }) {
  return (
    <Frame
      code={code(lang)}
      head={
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden truncate font-mono text-[11px] text-[#9aa1b5] sm:inline">{title}</span>
          <div role="tablist" aria-label="Language" className="flex items-center gap-0.5">
            {LANGS.map((l) => (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={lang === l.id}
                onClick={() => onLang(l.id)}
                className={cn(
                  "rounded-md px-2 py-1 text-[11px] font-semibold transition-colors pointer-coarse:min-h-9",
                  lang === l.id ? "bg-[#ffffff14] text-[#eef0f6]" : "text-[#8a91a6] hover:text-[#eef0f6]",
                )}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>
      }
    />
  );
}

/** A fixed sample: a response, an event, a script. */
export function SamplePanel({ label, code, json = false, className }: { label: string; code: string; json?: boolean; className?: string }) {
  return <Frame className={className} code={code} json={json} head={<span className="text-[11px] font-semibold uppercase tracking-wider text-[#9aa1b5]">{label}</span>} />;
}
