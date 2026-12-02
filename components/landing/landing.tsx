"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { BtnLink } from "~/components/app/kit";
import { navLinkClass } from "~/components/app/app-header";
import { FiberKnot } from "~/components/landing/fiber-knot";
import { ckb } from "~/lib/format";
import { cn } from "~/lib/utils";

/**
 * The landing page, in the layout of the team's "modern-landing-page" template: a row of capitals for navigation, a
 * red-tinted eyebrow, a large headline, two pill buttons, step dots, and a glowing object on the right, all over the
 * template's 3D scene (root layout).
 */

const SECTIONS = [
  { id: "flow", label: "How it works" },
  { id: "rules", label: "Rules" },
  { id: "live", label: "Live" },
  { id: "principles", label: "Why Fiber" },
];

function TopNav() {
  return (
    // pt: below the status bar of a phone with a notch (viewport-fit=cover).
    <nav className="relative z-10 flex items-center gap-6 px-6 pb-4 pt-[calc(1rem+env(safe-area-inset-top))] md:px-16 md:py-8">
      <Link href="/" className="inline-flex min-h-11 items-center font-display text-lg text-white">
        TASKFIBER
      </Link>
      <ul className="ml-auto flex items-center gap-3 text-white md:ml-10 md:gap-12">
        {SECTIONS.map((s) => (
          <li key={s.id} className="hidden lg:block">
            <a href={`#${s.id}`} className={cn(navLinkClass, "inline-flex min-h-11 items-center text-sm")}>
              {s.label}
            </a>
          </li>
        ))}
        <li>
          <Link href="/work" className={cn(navLinkClass, "inline-flex min-h-11 min-w-11 items-center justify-center text-sm")}>
            Work
          </Link>
        </li>
        <li>
          <Link href="/requester" className={cn(navLinkClass, "inline-flex min-h-11 min-w-11 items-center justify-center text-sm")}>
            Request
          </Link>
        </li>
      </ul>
    </nav>
  );
}

const STEPS = [
  { title: "Fund once", caption: "Budget funded over Fiber", note: "The requester pays the budget estimate to TaskFiber over Fiber. Unspent budget is refunded over Fiber at the end." },
  { title: "Qualify", caption: "8 of 10 to qualify", note: "A worker answers 10 items with known answers in the browser. 8 right unlocks paid work; their own Fiber node runs in the tab." },
  { title: "Label a batch", caption: "18 items + 2 hidden checks", note: "18 real items and 2 hidden checks. Keyboard shortcuts, phone-friendly. No minimum payout, no weekly cycle." },
  { title: "Paid, then released", caption: "+10 CKB, paid in seconds", note: "Both checks right and accuracy ≥ 80%: the batch is paid to the worker's node at once. Only then does the requester see those results." },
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
    <section id="hero" className="relative flex min-h-screen flex-col supports-[min-height:100dvh]:min-h-dvh">
      <TopNav />
      <div className="relative z-10 grid flex-1 items-center gap-10 px-6 pb-24 pt-6 md:px-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:pt-0">
        <div className="max-w-3xl">
          <p className="mb-4 font-display text-sm uppercase tracking-wider text-red-200/90">AI data work, paid over Fiber:</p>
          <h1 className="mb-6 font-display text-[clamp(2.1rem,5.2vw,4.25rem)] uppercase leading-[1.12] text-white">
            Paid per batch.
            <br />
            Over Fiber.
            <br />
            Released after payment.
          </h1>
          <p className="mb-10 max-w-xl text-base leading-relaxed text-white/90">
            A microtask marketplace for AI data work. Workers anywhere are paid in seconds after each batch of 20 passes hidden
            quality checks. Requesters see a result only once its worker has been paid.
          </p>
          <div className="mb-12 flex flex-wrap gap-4">
            <BtnLink href="/work" tone="primary" size="lg">
              Start working
            </BtnLink>
            <BtnLink href="/requester" tone="outline" size="lg">
              Post a project
            </BtnLink>
          </div>
          <div className="flex items-center gap-2">
            {/* 44 px buttons around 10 px dots: easy to tap, the same look. */}
            <div className="-ml-[17px] flex" role="tablist" aria-label="How a batch is paid">
              {STEPS.map((s, i) => (
                <button
                  key={s.title}
                  role="tab"
                  aria-selected={step === i}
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
          <p className="absolute inset-x-0 bottom-[6%] flex justify-center">
            <span
              key={step}
              className={cn(
                "tf-in rounded-full border px-4 py-1.5 font-display text-[11px] uppercase tracking-wider [text-shadow:none]",
                step === STEPS.length - 1 ? "border-white bg-white text-primary-foreground glow-red" : "border-white/30 bg-card/85 text-white backdrop-blur-md",
              )}
            >
              {STEPS[step]?.caption}
            </span>
          </p>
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
    <section id={id} className="relative mx-auto max-w-7xl scroll-mt-8 px-6 py-24 md:px-16">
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
  const items: [string, string][] = [
    [stats ? String(stats.payoutsPaid) : "—", "Batch payouts sent over Fiber"],
    [stats ? ckb(stats.ckbPaid, 2) : "—", "Testnet CKB paid to workers"],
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
    <Section id="principles" eyebrow="Why Fiber:" title="Small work, paid at once">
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
      <Flow />
      <Rules />
      <Live />
      <Principles />
      <Colophon />
    </main>
  );
}
