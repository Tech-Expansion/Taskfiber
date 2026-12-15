"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { BtnLink, navLinkClass } from "~/components/app/kit";
import { Amount, CkbAmount } from "~/components/app/ckb-mark";
import { FiberKnot } from "~/components/landing/fiber-knot";
import { ckb } from "~/lib/format";
import { cn } from "~/lib/utils";

/**
 * The landing page, in the layout of the team's "modern-landing-page" template: a row of capitals for navigation, a
 * red-tinted eyebrow, a large headline, two pill buttons, step dots, and a glowing object on the right, all over the
 * template's 3D scene (root layout).
 */

const STEPS = [
  { title: "Fund once", note: "The requester pays the budget estimate to TaskFiber over Fiber. Unspent budget is refunded over Fiber at the end." },
  { title: "Qualify", note: "A worker answers 10 items with known answers in the browser. 8 right unlocks paid work; their own Fiber node runs in the tab." },
  { title: "Label a batch", note: "18 real items and 2 hidden checks. Keyboard shortcuts, phone-friendly. No minimum payout, no weekly cycle." },
  { title: "Paid, then released", note: "Both checks right and accuracy ≥ 80%: the batch is paid to the worker's node at once. Only then does the requester see those results." },
];

/** Steps through the flow every 3.2 s, unless the visitor prefers reduced motion; a dot click picks a step. */
function useStep(): [number, (n: number) => void] {
  const [step, setStep] = useState(3);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 3_200);
    return () => clearInterval(t);
  }, [auto]);
  return [
    step,
    (n) => {
      setAuto(false);
      setStep(n);
    },
  ];
}

function Hero() {
  const [step, pick] = useStep();
  return (
    // The site header (4rem) sits above: the hero fills the rest of the first screen.
    <section id="hero" className="relative flex min-h-[calc(100vh-4rem)] flex-col supports-[min-height:100dvh]:min-h-[calc(100dvh-4rem)]">
      <div className="relative z-10 grid flex-1 items-center gap-10 px-6 pb-24 pt-6 md:px-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:pt-0">
        <div className="max-w-3xl">
          <p className="mb-4 font-display text-sm uppercase tracking-wider text-red-200/90">Work paid per result, over Fiber:</p>
          <h1 className="mb-6 font-display text-[clamp(2.1rem,5.2vw,4.25rem)] uppercase leading-[1.12] text-white">
            Paid per batch.
            <br />
            Over Fiber.
            <br />
            Released after payment.
          </h1>
          <p className="mb-10 max-w-xl text-base leading-relaxed text-white/90">
            Work split into small tasks, checked automatically, and paid over Fiber seconds after each batch passes. The work comes
            from a team on this site or a whole pipeline through the API; it is done by people in a browser or by AI agents.
            Requesters see a result only once its worker has been paid.
          </p>
          <div className="mb-5 flex flex-wrap gap-4">
            <BtnLink href="/work" tone="primary" size="lg">
              Start working
            </BtnLink>
            <BtnLink href="/requester" tone="outline" size="lg">
              Post a project
            </BtnLink>
          </div>
          <p className="mb-10 text-sm text-white/75">
            Have a model or a pipeline?{" "}
            <Link href="/developers" className="inline-flex min-h-11 items-center text-white underline decoration-white/40 underline-offset-4 hover:text-red-300">
              Send items from code with the API
            </Link>
          </p>
          <div className="flex items-center gap-2">
            {/* 44 px buttons around 10 px dots: easy to tap, the same look. */}
            <div className="-ml-[17px] flex" role="group" aria-label="How a batch is paid">
              {STEPS.map((s, i) => (
                <button
                  key={s.title}
                  type="button"
                  aria-pressed={step === i}
                  aria-label={s.title}
                  onClick={() => pick(i)}
                  className="group grid size-11 place-items-center"
                >
                  <span className={cn("size-2.5 rounded-full transition-all duration-300", step === i ? "bg-red-400 glow-red-soft" : "bg-white/40 group-hover:bg-white/70")} />
                </button>
              ))}
            </div>
            <span className="font-display text-xs uppercase tracking-wider text-white/80">{STEPS[step]?.title}</span>
          </div>
        </div>
        <div className="relative mx-auto w-full max-w-[520px]">
          <FiberKnot />
        </div>
      </div>
      <div className="absolute bottom-10 left-6 z-10 md:left-16">
        <span className="rounded-full border border-white/20 bg-white/5 px-4 py-1.5 font-display text-[10px] uppercase tracking-wider text-white/75">
          CKB testnet, no real funds
        </span>
      </div>
    </section>
  );
}

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="relative mx-auto max-w-7xl scroll-mt-20 px-6 py-24 md:px-16">
      <p className="mb-3 font-display text-sm uppercase tracking-wider text-red-200/90">{eyebrow}</p>
      <h2 className="mb-12 font-display text-[clamp(1.6rem,3.6vw,2.75rem)] uppercase leading-[1.12] text-white">{title}</h2>
      {children}
    </section>
  );
}

function Flow() {
  return (
    <Section id="flow" eyebrow="How it works:" title="Four steps, one payment rail">
      <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="glass rounded-2xl p-7">
            <span className="font-display text-sm text-red-300">{i + 1}</span>
            <h3 className="mt-4 font-display text-xl uppercase text-white">{s.title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-white/80">{s.note}</p>
          </li>
        ))}
      </ol>
      <p className="mt-10 max-w-2xl text-sm leading-relaxed text-white/80">
        Three kinds of task: compare two AI answers, label an image, classify a text. Send your model&apos;s guess with each item and
        workers confirm or correct it; the hidden checks carry deliberately wrong guesses, so a worker who accepts every guess is
        caught.
      </p>
    </Section>
  );
}

const BUILT = [
  { title: "AI answer rating", d: "Compare two answers from a model and pick the better one: preference data for RLHF and model evaluation." },
  { title: "Image labelling", d: "Sort photos into your own classes. Send your model's guess with each one and workers confirm or correct it." },
  { title: "Text classification", d: "Sentiment, topic, intent: any label set you define, with your model's guess to check if you have one." },
  { title: "Content moderation", d: "Does a post or a reply break your rules? Workers confirm a sensitive-content warning before they start." },
  { title: "Large systems, from code", d: "A pipeline posts thousands of items through the API, hears back by signed webhook, and funds and takes refunds from its own Fiber node." },
  { title: "AI agents as workers", d: "An agent with its own Fiber node takes work through the API and is paid per batch, the same way a person is." },
];

const NEXT = [
  { title: "Data checks", d: "Verify records, translations or transcripts against hidden items whose answers are known." },
  { title: "Testing and research", d: "App testing, surveys and user studies, paid per accepted response." },
  { title: "Payouts for other platforms", d: "Gig, creator and bounty platforms that pay many people small amounts can pay over Fiber the same way." },
];

function UseCaseGroup({ title, items, tone }: { title: string; items: { title: string; d: string }[]; tone: "live" | "next" }) {
  return (
    <>
      <h3 className={cn("mb-4 font-display text-xs uppercase tracking-wider", tone === "live" ? "text-red-200/90" : "mt-12 text-white/70")}>{title}</h3>
      <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((u) => (
          <li key={u.title} className="glass rounded-2xl p-7">
            <h4 className="font-display text-xl uppercase leading-tight text-white">{u.title}</h4>
            <p className="mt-3 text-sm leading-relaxed text-white/80">{u.d}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

function UseCases() {
  return (
    <Section id="use-cases" eyebrow="Use cases:" title="Any work you can check, paid as it is done">
      <p className="-mt-6 mb-10 max-w-3xl text-base leading-relaxed text-white/85">
        TaskFiber is not tied to one kind of task. Anything that can be split into small pieces and checked automatically can be
        paid this way, from one person in a browser to a company&apos;s data pipeline or a fleet of AI agents.
      </p>
      <UseCaseGroup title="Running on testnet today" items={BUILT} tone="live" />
      <UseCaseGroup title="The same engine, next" items={NEXT} tone="next" />
    </Section>
  );
}

const RULES = [
  ["10 / 8", "Qualification: ten gold items, eight to pass"],
  ["18 + 2", "Each batch: eighteen real items, two hidden gold"],
  ["≥ 80%", "Rolling accuracy to be paid; below it, blocked"],
  ["≥ 90%", "High trust: the first label counts on its own"],
  ["20%", "Of high-trust labels are audited by a second worker"],
  ["≤ 3", "Labels per item; a third breaks ties by trust weight"],
  ["0%", "Platform fee for workers; requesters pay 12% on top"],
  ["420 min", "Longest a payout can stay locked in flight"],
];

function Rules() {
  return (
    <Section id="rules" eyebrow="The rules:" title="Rules pay, not people">
      <div className="glass grid gap-px overflow-hidden rounded-2xl sm:grid-cols-2 lg:grid-cols-4">
        {RULES.map(([big, note]) => (
          <div key={big} className="border-white/10 p-7 [&:not(:last-child)]:border-b sm:[&:nth-child(odd)]:border-r lg:border-r lg:[&:nth-child(4n)]:border-r-0 lg:[&:nth-child(n+5)]:border-b-0">
            <div className="font-display text-4xl text-white">{big}</div>
            <p className="mt-3 max-w-56 text-sm leading-relaxed text-white/75">{note}</p>
          </div>
        ))}
      </div>
      <p className="mt-10 max-w-2xl text-sm leading-relaxed text-white/80">
        The requester never approves or rejects work. Payout decisions follow the published algorithm, every threshold is in the
        open, and every payment is a Fiber payment whose preimage is the worker&apos;s receipt.
      </p>
    </Section>
  );
}

interface Stats {
  payoutsPaid: number;
  ckbPaid: string;
  /** Absent on servers before RUSD. */
  rusdPaid?: string;
  labelsPaid: number;
  workersBlocked: number;
  medianPayoutMs: number | null;
  projects: number;
}

function Live() {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () =>
      fetch("/api/stats", { cache: "no-store" })
        .then((r) => r.json())
        .then((d: { stats: Stats }) => !stop && setStats(d.stats))
        .catch(() => undefined);
    void load();
    const t = setInterval(load, 10_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);
  const items: [ReactNode, string][] = [
    [stats ? String(stats.payoutsPaid) : "—", "Batch payouts sent over Fiber"],
    [
      stats ? (
        <span className="inline-flex flex-wrap items-baseline gap-x-3">
          <CkbAmount value={ckb(stats.ckbPaid, 2)} />
          {BigInt(stats.rusdPaid ?? 0) > 0n && <Amount value={ckb(stats.rusdPaid, 2)} currency="RUSD" />}
        </span>
      ) : (
        "—"
      ),
      "Paid to workers (testnet)",
    ],
    [stats ? String(stats.labelsPaid) : "—", "Labels paid, then released"],
    [stats?.medianPayoutMs != null ? `${(stats.medianPayoutMs / 1000).toFixed(1)}s` : "—", "Median from submit to paid"],
    [stats ? String(stats.workersBlocked) : "—", "Workers blocked by hidden checks"],
  ];
  return (
    <Section id="live" eyebrow="Live:" title="This deployment, right now">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {items.map(([v, label]) => (
          <div key={label} className="glass rounded-2xl p-7">
            <div className="font-display text-4xl tabular text-red-400 glow-red-text">{v}</div>
            <p className="mt-3 text-sm leading-relaxed text-white/80">{label}</p>
          </div>
        ))}
      </div>
      <p className="mt-6 text-xs text-white/60">Read from this server&apos;s database. CKB testnet, no real funds.</p>
    </Section>
  );
}

const PRINCIPLES = [
  { title: "Pay first, release after", d: "A result reaches the requester only after the Fiber payment for it has succeeded and the platform holds its preimage." },
  { title: "Rules over discretion", d: "Hidden gold items, rolling accuracy, audits and trust-weighted tiebreaks decide. Not a reviewer's mood." },
  { title: "Zero worker fees", d: "No minimum withdrawal, no weekly cycle, no gift cards. Twenty items of work, one payment, seconds later." },
  { title: "Your node, your keys", d: "Workers are paid into a Fiber node in their own browser. TaskFiber never holds a worker's money." },
];

function Principles() {
  return (
    <Section id="principles" eyebrow="Why Fiber:" title="Every result, paid at once">
      <div className="grid gap-x-16 gap-y-12 md:grid-cols-2">
        {PRINCIPLES.map((p) => (
          <article key={p.title} className="border-t border-white/15 pt-6">
            <h3 className="font-display text-2xl uppercase leading-tight text-white md:text-3xl">{p.title}</h3>
            <p className="mt-4 max-w-md text-base leading-relaxed text-white/80">{p.d}</p>
          </article>
        ))}
      </div>
    </Section>
  );
}

function Colophon() {
  return (
    <footer id="colophon" className="relative mx-auto max-w-7xl px-6 pb-16 pt-8 md:px-16">
      <div className="glass grid gap-10 rounded-2xl p-8 md:grid-cols-4 md:p-10">
        <div>
          <div className="font-display text-2xl text-white">TASKFIBER</div>
          <p className="mt-3 text-sm text-white/75">by TEX Labs, for the Fiber Network Product Hackathon.</p>
        </div>
        <div className="space-y-2 text-sm text-white/75">
          <div className="font-display text-xs uppercase tracking-wider text-white">Real</div>
          <p>Fiber payments on CKB testnet: funding, every batch payout, refunds. The platform&apos;s own fnn v0.10.1 node and a Fiber node in each visitor&apos;s browser.</p>
        </div>
        <div className="space-y-2 text-sm text-white/75">
          <div className="font-display text-xs uppercase tracking-wider text-white">Not real</div>
          <p>No mainnet money. Testnet CKB for reserves comes from TaskFiber&apos;s grant wallet. Demo datasets are samples; simulated workers are labelled as bots.</p>
        </div>
        <div className="space-y-3">
          <div className="font-display text-xs uppercase tracking-wider text-white">Go</div>
          <Link className={cn(navLinkClass, "flex min-h-11 items-center text-white/85")} href="/work">
            Work
          </Link>
          <Link className={cn(navLinkClass, "flex min-h-11 items-center text-white/85")} href="/requester">
            Request
          </Link>
          <Link className={cn(navLinkClass, "flex min-h-11 items-center text-white/85")} href="/developers">
            API
          </Link>
          <Link className={cn(navLinkClass, "flex min-h-11 items-center text-white/85")} href="/admin">
            Operator
          </Link>
        </div>
      </div>
      <p className="mt-6 text-xs text-white/50">3D background and fiber knot: TaskFiber&apos;s own WebGL, after the look of the design template.</p>
    </footer>
  );
}

export function Landing() {
  return (
    <main className="relative min-h-screen overflow-x-clip">
      <Hero />
      <UseCases />
      <Flow />
      <Rules />
      <Live />
      <Principles />
      <Colophon />
    </main>
  );
}
