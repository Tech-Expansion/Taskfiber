"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Search } from "lucide-react";
import { CopyValue } from "~/components/app/kit";
import { cn } from "~/lib/utils";
import { RequestPanel, SamplePanel } from "./code-panel";
import { snippet, type Lang } from "./snippets";
import { AGENT_LOOP, ERRORS, GROUPS, VERIFY_SAMPLE, WEBHOOK_EVENTS, WEBHOOK_SAMPLE, type Endpoint, type Method, type Param } from "./spec";

/**
 * The API page, laid out like the big API references (Stripe, Resend; studied 2026-12-09): a sidebar with a
 * filter, the overview pages, then each resource's endpoints with coloured method badges; per endpoint, its description
 * and parameters on the left and, on wide screens, its request (cURL / Node.js / Python) and response on the right,
 * staying in view. One long page with anchors, so search-in-page and links to a section work.
 */

const METHOD_TONE: Record<Method, string> = {
  GET: "bg-emerald-400/15 text-emerald-200",
  POST: "bg-sky-400/15 text-sky-100",
  PUT: "bg-amber-400/15 text-amber-100",
  DELETE: "bg-rose-400/15 text-rose-200",
};

export function MethodBadge({ method, small = false }: { method: Method; small?: boolean }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded font-mono font-semibold", small ? "w-10 py-px text-[9.5px]" : "px-1.5 py-0.5 text-[11px]", METHOD_TONE[method])}>
      {method === "DELETE" && small ? "DEL" : method}
    </span>
  );
}

interface NavItem {
  id: string;
  title: string;
  method?: Method;
}

const OVERVIEW: NavItem[] = [
  { id: "introduction", title: "Introduction" },
  { id: "quickstart", title: "Quick start" },
  { id: "agents", title: "AI agents" },
  { id: "authentication", title: "Authentication" },
  { id: "errors", title: "Errors" },
];

const WEBHOOKS: NavItem[] = [
  { id: "webhook-endpoint", title: "Your endpoint" },
  { id: "webhook-events", title: "Events" },
  { id: "webhook-signatures", title: "Verify signatures" },
];

const NAV: { title: string; items: NavItem[] }[] = [
  { title: "Overview", items: OVERVIEW },
  ...GROUPS.map((g) => ({ title: g.title, items: g.endpoints.map((e) => ({ id: e.id, title: e.title, method: e.method })) })),
  { title: "Webhooks", items: WEBHOOKS },
];

const LANG_KEY = "tf-api-lang";

export function ApiReference({ origin, keys, webhook }: { origin: string; keys: ReactNode; webhook?: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("curl");
  useEffect(() => {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "curl" || saved === "node" || saved === "python") setLangState(saved);
  }, []);
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      // Storage blocked: the choice lasts until reload.
    }
  };
  const active = useActiveSection(NAV.flatMap((g) => g.items.map((i) => i.id)));
  const platform = GROUPS.flatMap((g) => g.endpoints).find((e) => e.id === "platform")!;

  return (
    <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[220px_minmax(0,1fr)]">
      <Sidebar active={active} />
      <div className="min-w-0">
        <MobileJump />

        <Section first id="introduction" code={<RequestPanel title="GET /api/platform" lang={lang} onLang={setLang} code={(l) => snippet(l, platform, origin)} />}>
          <h1 className="text-3xl font-semibold tracking-tight text-white">TaskFiber API</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Everything the Request pages do, from your code: create a labelling project, fund it from your own Fiber node, collect results as workers are
            paid, and close it to get the rest back. And everything a worker does, so an AI agent can earn: find work, pass the test, label batches,
            be paid over Fiber into its own node. JSON over HTTPS. CKB testnet only; a project pays in CKB or in RUSD, a dollar stablecoin.
          </p>
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-white">Base URL</div>
            <div className="inline-flex max-w-full items-center rounded-lg border border-white/15 bg-white/5 px-3 py-2">
              <CopyValue value={`${origin}/api`} className="text-sm" />
            </div>
          </div>
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            <li>
              Amounts are strings of base units of the project&apos;s <Code>currency</Code>, 8 decimals for CKB and RUSD alike (1 CKB = 100,000,000
              shannons); the <Code>price</Code> and <Code>amount</Code> inputs are decimal strings.
            </li>
            <li>
              Ids have a prefix: <Code>prj_</Code> project, <Code>itm_</Code> item, <Code>fnd_</Code> funding, <Code>rfd_</Code> refund, <Code>bat_</Code>{" "}
              batch, <Code>pay_</Code> payout.
            </li>
          </ul>
        </Section>

        <Section
          id="quickstart"
          code={<SamplePanel label="your shell" code={`export TF=${origin}\nexport TF_KEY=tfk_your_key`} />}
        >
          <H2>Quick start</H2>
          <p className="text-sm text-muted-foreground">From a script to a refund, in six calls.</p>
          <ol className="space-y-2">
            {[
              ["authentication", "Create an API key", "below, under Authentication"],
              ["create-project", "Create a project", "items, labels, price per label"],
              ["register-node", "Register your Fiber node", "then open a channel to TaskFiber"],
              ["fund-project", "Fund it", "pay the invoice from your node"],
              ["get-results", "Collect results", "when results.released arrives"],
              ["close-project", "Close it", "and attach an invoice for the refund"],
            ].map(([id, title, hint], i) => (
              <li key={id}>
                <a href={`#${id}`} className="group flex items-center gap-3 rounded-lg border border-white/10 px-3 py-2.5 transition-colors hover:border-white/25">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-white/20 text-[11px] font-semibold text-white tabular">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="text-sm font-medium text-white">{title}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{hint}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="agents" code={<SamplePanel label="an AI agent's loop, with its key" code={AGENT_LOOP} />}>
          <H2>AI agents</H2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            A model can do a worker&apos;s job and be paid over Fiber into its own fnn node. Same rules as a person: hidden check items, a minimum accuracy,
            no pay for a failed batch. Give it a key, never your session.
          </p>
          <ol className="space-y-2">
            {[
              ["authentication", "Make a key for the agent", "signed in, below"],
              ["register-node", "Register its fnn node", "with fundingLock; connect over TCP"],
              ["list-work", "Find work", "the model picks a project"],
              ["start-qualification", "Pass the test", "hidden check items"],
              ["open-channel", "Set up the payout channel", "fund its node, then a worker channel"],
              ["get-batch", "Label batches", "submit; a passed batch is paid"],
              ["attach-invoice", "Take the payout", "an invoice per payout.invoice_requested"],
            ].map(([id, title, hint], i) => (
              <li key={id}>
                <a href={`#${id}`} className="group flex items-center gap-3 rounded-lg border border-white/10 px-3 py-2.5 transition-colors hover:border-white/25">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-white/20 text-[11px] font-semibold text-white tabular">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="text-sm font-medium text-white">{title}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{hint}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ol>
        </Section>

        <Section
          id="authentication"
          code={<SamplePanel label="an authenticated request" code={`curl ${origin}/api/projects \\\n  -H "Authorization: Bearer $TF_KEY"`} />}
        >
          <H2>Authentication</H2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Send your key as <Code>Authorization: Bearer tfk_…</Code>. A key acts as your account; it cannot make keys, change the webhook or swap your
            Fiber node. Keys are shown once: we keep only a hash.
          </p>
          {keys}
        </Section>

        <Section id="errors" code={<SamplePanel label="error · 404" json code={JSON.stringify({ error: { code: "not_found", message: "Project not found." } }, null, 2)} />}>
          <H2>Errors</H2>
          <p className="text-sm text-muted-foreground">
            An error answers <Code>{"{ error: { code, message } }"}</Code> with its HTTP status. The message is written for people.
          </p>
          <ul className="divide-y divide-white/10 rounded-xl border border-white/10" aria-label="HTTP statuses">
            {ERRORS.map(([status, what]) => (
              <li key={status} className="flex min-w-0 gap-4 px-4 py-2.5 text-sm">
                <code className="w-10 shrink-0 font-mono text-[13px] font-semibold text-white">{status}</code>
                <span className="min-w-0 text-muted-foreground">{what}</span>
              </li>
            ))}
          </ul>
        </Section>

        {GROUPS.map((g) => (
          <div key={g.id}>
            <GroupTitle>{g.title}</GroupTitle>
            {g.endpoints.map((e) => (
              <EndpointSection key={e.id} ep={e} origin={origin} lang={lang} setLang={setLang} />
            ))}
          </div>
        ))}

        <GroupTitle>Webhooks</GroupTitle>
        <Section id="webhook-endpoint" code={<SamplePanel label="an event" code={WEBHOOK_SAMPLE} />}>
          <H3>Your endpoint</H3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            We POST signed JSON to one https URL per account. Answer 2xx within 5 seconds, or we retry after 30 s, 2 min, 10 min, 1 h and 6 h. An event can
            arrive twice: skip a <Code>TaskFiber-Delivery</Code> id you have seen.
          </p>
          {webhook}
        </Section>
        <Section id="webhook-events">
          <H3>Events</H3>
          <p className="text-sm text-muted-foreground">
            Each event carries <Code>id</Code>, <Code>type</Code>, <Code>createdAt</Code>, <Code>projectId</Code> and the <Code>data</Code> below.
          </p>
          {/* Rows, not a table: each fact wraps in its own line, so no column is ever cut off. */}
          <ul className="divide-y divide-white/10 rounded-xl border border-white/10" aria-label="Webhook events">
            {WEBHOOK_EVENTS.map(([type, when, data]) => (
              <li key={type} className="grid min-w-0 gap-1 px-4 py-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-6">
                <code className="break-all font-mono text-[13px] font-semibold text-white">{type}</code>
                <div className="min-w-0 space-y-1">
                  <div className="text-sm text-muted-foreground">{when}</div>
                  {data !== "—" && (
                    <div className="flex flex-wrap gap-1.5">
                      {data.split(", ").map((d) => (
                        <Code key={d}>{d}</Code>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Section>
        <Section id="webhook-signatures" code={<SamplePanel label="node" code={VERIFY_SAMPLE} />}>
          <H3>Verify signatures</H3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            <Code>TaskFiber-Signature</Code> is <Code>t=&lt;time&gt;,v1=&lt;hex&gt;</Code>: an HMAC-SHA256 of <Code>&lt;time&gt;.&lt;raw body&gt;</Code> with your
            signing secret. Check it on the raw body, before parsing, and refuse times older than 5 minutes.
          </p>
        </Section>

        <p className="border-t border-white/10 py-8 text-xs text-muted-foreground">
          Limits: 5 active keys and one webhook per account; up to 5,000 items per project. Tested with fnn v0.10.1.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ Layout pieces */

function Section({ id, children, code, first = false }: { id: string; children: ReactNode; code?: ReactNode; first?: boolean }) {
  return (
    <section
      id={id}
      data-api-section
      // Two columns only when there is code beside the text; a section without code uses the whole width.
      className={cn("min-w-0 scroll-mt-24 py-10", code && "xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:gap-10", first ? "pt-2" : "border-t border-white/10")}
    >
      <div className="min-w-0 space-y-4">{children}</div>
      {code && <div className="mt-6 min-w-0 space-y-3 xl:sticky xl:top-24 xl:mt-0 xl:self-start">{code}</div>}
    </section>
  );
}

const H2 = ({ children }: { children: ReactNode }) => <h2 className="text-2xl font-semibold tracking-tight text-white">{children}</h2>;
const H3 = ({ children }: { children: ReactNode }) => <h3 className="text-xl font-semibold tracking-tight text-white">{children}</h3>;
const GroupTitle = ({ children }: { children: ReactNode }) => (
  <div className="border-t border-white/10 pt-12 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{children}</div>
);
const Code = ({ children }: { children: ReactNode }) => <code className="rounded bg-white/8 px-1 py-px font-mono text-[0.85em] text-white/90">{children}</code>;

function EndpointSection({ ep, origin, lang, setLang }: { ep: Endpoint; origin: string; lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <Section
      id={ep.id}
      code={
        <>
          <RequestPanel title={`${ep.method} ${ep.path}`} lang={lang} onLang={setLang} code={(l) => snippet(l, ep, origin)} />
          <SamplePanel label="Response" json code={JSON.stringify(ep.response, null, 2)} />
          {ep.extra && <SamplePanel label={ep.extra.label} code={ep.extra.code} />}
        </>
      }
    >
      <H3>{ep.title}</H3>
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
        <MethodBadge method={ep.method} />
        <span className="truncate font-mono text-sm text-white">{ep.path}</span>
        {ep.public && <span className="ml-auto shrink-0 text-xs text-muted-foreground">no key</span>}
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">{ep.summary}</p>
      {ep.pathParams && <Params title="Path parameters" params={ep.pathParams} />}
      {ep.query && <Params title="Query parameters" params={ep.query} />}
      {ep.body && <Params title={ep.example.multipart ? "Form data" : "Body parameters"} params={ep.body} />}
      {ep.notes && (
        <ul className="space-y-1 text-sm text-muted-foreground">
          {ep.notes.map((n) => (
            <li key={n} className="flex gap-2">
              <span aria-hidden="true">·</span>
              {n}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Params({ title, params }: { title: string; params: Param[] }) {
  return (
    <div>
      <div className="border-b border-white/10 pb-2 text-sm font-semibold text-white">{title}</div>
      <ul>
        {params.map((p) => (
          <ParamRow key={p.name} p={p} />
        ))}
      </ul>
    </div>
  );
}

function ParamRow({ p }: { p: Param }) {
  return (
    <li className="space-y-1 border-b border-white/10 py-3 last:border-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <code className="font-mono text-[13px] font-semibold text-white">{p.name}</code>
        {p.type && <span className="font-mono text-xs text-muted-foreground">{p.type}</span>}
        {p.required && <span className="rounded bg-amber-400/15 px-1.5 py-px text-[10.5px] font-semibold text-amber-100">required</span>}
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">{p.description}</p>
      {p.children && (
        <details className="group mt-1">
          <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-full border border-white/12 px-3 text-xs text-white/80 hover:border-white/25">
            <span className="group-open:hidden">Show child parameters</span>
            <span className="hidden group-open:inline">Hide child parameters</span>
          </summary>
          <ul className="mt-2 rounded-lg border border-white/10 px-3">
            {p.children.map((c) => (
              <ParamRow key={c.name} p={c} />
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** The section in view, for the sidebar's highlight: the last one whose top has passed just under the header. */
function useActiveSection(ids: string[]): string {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 120) current = id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return active;
}

function Sidebar({ active }: { active: string }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const w = q.trim().toLowerCase();
    if (!w) return NAV;
    return NAV.map((g) => ({ ...g, items: g.items.filter((i) => `${i.title} ${i.method ?? ""} ${g.title}`.toLowerCase().includes(w)) })).filter((g) => g.items.length > 0);
  }, [q]);
  return (
    <aside className="hidden lg:block">
      <nav aria-label="API reference" className="sticky top-24 max-h-[calc(100dvh-7rem)] space-y-5 overflow-y-auto overscroll-contain pb-8 pr-2">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter"
            aria-label="Filter the reference"
            className="min-h-9 w-full rounded-lg border border-white/15 bg-card/70 py-1.5 pl-8 pr-3 text-sm text-white outline-none placeholder:text-white/40 focus:border-red-400"
          />
        </label>
        {groups.map((g) => (
          <div key={g.title}>
            <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{g.title}</div>
            <ul className="space-y-px">
              {g.items.map((i) => (
                <li key={i.id}>
                  <a
                    href={`#${i.id}`}
                    aria-current={active === i.id ? "location" : undefined}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors",
                      active === i.id ? "bg-white/10 font-medium text-white" : "text-white/70 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    {i.method && <MethodBadge method={i.method} small />}
                    <span className="truncate">{i.title}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}

/** Phones and tablets: the sidebar's sections as one "Jump to" list. */
function MobileJump() {
  return (
    <div className="mb-4 lg:hidden">
      <select
        aria-label="Jump to a section"
        defaultValue=""
        onChange={(e) => {
          if (e.target.value) document.getElementById(e.target.value)?.scrollIntoView({ behavior: "smooth" });
        }}
        className="min-h-11 w-full rounded-xl border border-white/15 bg-card px-3 text-sm text-white"
      >
        <option value="" disabled>
          Jump to…
        </option>
        {NAV.map((g) => (
          <optgroup key={g.title} label={g.title}>
            {g.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.method ? `${i.method} · ` : ""}
                {i.title}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
