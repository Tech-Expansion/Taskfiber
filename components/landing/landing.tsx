"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { AnimatedNoise } from "~/components/signal/animated-noise";
import { BitmapChevron } from "~/components/signal/bitmap-chevron";
import { HighlightText } from "~/components/signal/highlight-text";
import { ScrambleTextOnHover } from "~/components/signal/scramble-text";
import { SplitFlapAudioProvider, SplitFlapMuteToggle, SplitFlapText } from "~/components/signal/split-flap-text";
import { ckb } from "~/lib/format";
import { cn } from "~/lib/utils";

gsap.registerPlugin(ScrollTrigger);

const NAV = [
  { id: "hero", label: "Index" },
  { id: "flow", label: "How it works" },
  { id: "rules", label: "The rules" },
  { id: "live", label: "Live" },
  { id: "principles", label: "Principles" },
  { id: "colophon", label: "Colophon" },
];

function SideNav() {
  const [active, setActive] = useState("hero");
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)), { threshold: 0.3 });
    NAV.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);
  return (
    <nav className="fixed left-0 top-0 z-50 hidden h-screen w-16 flex-col justify-center border-r border-border/30 bg-background/80 backdrop-blur-sm md:flex md:w-20">
      <div className="flex flex-col gap-6 px-4">
        {NAV.map(({ id, label }) => (
          <button key={id} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" })} className="group relative flex items-center gap-3">
            <span className={cn("h-1.5 w-1.5 rounded-full transition-all duration-300", active === id ? "scale-125 bg-accent" : "bg-muted-foreground/40 group-hover:bg-foreground/60")} />
            <span
              className={cn(
                "absolute left-6 whitespace-nowrap font-mono text-[10px] uppercase tracking-widest opacity-0 transition-all duration-200 group-hover:left-8 group-hover:opacity-100",
                active === id ? "text-accent" : "text-muted-foreground",
              )}
            >
              {label}
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}

function CtaLink({ href, children, primary }: { href: string; children: string; primary?: boolean }) {
  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex items-center gap-3 border px-6 py-3 font-mono text-xs uppercase tracking-widest transition-all duration-200",
        primary ? "border-accent bg-accent text-accent-foreground hover:bg-accent/85" : "border-foreground/20 text-foreground hover:border-accent hover:text-accent",
      )}
    >
      <ScrambleTextOnHover text={children} as="span" duration={0.6} />
      <BitmapChevron className="transition-transform duration-[400ms] ease-in-out group-hover:rotate-45" />
    </Link>
  );
}

function Hero() {
  const section = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!section.current || !content.current) return;
    const ctx = gsap.context(() => {
      gsap.to(content.current, { y: -100, opacity: 0, scrollTrigger: { trigger: section.current, start: "top top", end: "bottom top", scrub: 1 } });
    }, section);
    return () => ctx.revert();
  }, []);
  return (
    <section ref={section} id="hero" className="relative flex min-h-screen items-center pl-6 pr-6 md:pl-28 md:pr-12">
      <AnimatedNoise opacity={0.03} />
      <div className="absolute left-4 top-1/2 hidden -translate-y-1/2 md:left-6 md:block">
        <span className="block origin-left -rotate-90 whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.3em] text-muted-foreground">Fiber · CKB</span>
      </div>
      <div ref={content} className="w-full flex-1">
        <SplitFlapAudioProvider>
          <div className="relative">
            <SplitFlapText text="TASKFIBER" speed={80} fontSize="clamp(2.4rem, 10.5vw, 11rem)" />
            <div className="mt-4">
              <SplitFlapMuteToggle />
            </div>
          </div>
        </SplitFlapAudioProvider>
        <h2 className="mt-4 font-display text-[clamp(1rem,3vw,2rem)] tracking-wide text-muted-foreground/70">Paid per batch. Over Fiber. Released after payment.</h2>
        <p className="mt-12 max-w-lg font-mono text-sm leading-relaxed text-muted-foreground">
          A microtask marketplace for AI data work. Workers anywhere are paid in seconds after each batch of 20 passes hidden
          quality checks. Requesters see a result only once its worker has been paid.
        </p>
        <div className="mt-16 flex flex-wrap items-center gap-6">
          <CtaLink href="/work" primary>
            Start working
          </CtaLink>
          <CtaLink href="/requester">Post a project</CtaLink>
          <a href="#flow" className="font-mono text-xs uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground">
            How it works
          </a>
        </div>
      </div>
      <div className="absolute bottom-8 right-8 md:bottom-12 md:right-12">
        <div className="border border-border px-4 py-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">CKB testnet · fnn v0.10.1</div>
      </div>
    </section>
  );
}

function SectionHead({ index, title, id }: { index: string; title: string; id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(ref.current, { x: -60, opacity: 0 }, { x: 0, opacity: 1, duration: 1, ease: "power3.out", scrollTrigger: { trigger: ref.current, start: "top 85%", toggleActions: "play none none reverse" } });
    });
    return () => ctx.revert();
  }, []);
  return (
    <div ref={ref} className="mb-16 pr-6 md:pr-12">
      <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">
        {index} / {id}
      </span>
      <h2 className="mt-4 font-display text-5xl tracking-tight md:text-7xl">{title}</h2>
    </div>
  );
}

const STEPS = [
  { n: "01", title: "Fund once", note: "The requester pays the budget estimate to TaskFiber over Fiber. Unspent budget is refunded over Fiber at the end." },
  { n: "02", title: "Qualify", note: "A worker answers 10 items with known answers in the browser. 8 right unlocks paid work; their own Fiber node runs in the tab." },
  { n: "03", title: "Label a batch", note: "18 real items and 2 hidden checks. Keyboard shortcuts, phone-friendly. No minimum payout, no weekly cycle." },
  { n: "04", title: "Paid, then released", note: "Both checks right and accuracy ≥ 80%: the batch is paid to the worker's node at once. Only then does the requester see those results." },
];

function Flow() {
  return (
    <section id="flow" className="relative py-32 pl-6 md:pl-28">
      <SectionHead index="01" id="How it works" title="FOUR STEPS, ONE PAYMENT RAIL" />
      <div className="grid gap-px bg-border/40 pr-6 md:grid-cols-4 md:pr-12">
        {STEPS.map((s) => (
          <article key={s.n} className="group bg-background p-8 transition-colors hover:bg-card">
            <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-muted-foreground">{s.n}</span>
            <h3 className="mt-6 font-display text-4xl tracking-tight transition-colors group-hover:text-accent">{s.title}</h3>
            <p className="mt-4 font-mono text-xs leading-relaxed text-muted-foreground">{s.note}</p>
          </article>
        ))}
      </div>
    </section>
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
    <section id="rules" className="relative py-32 pl-6 md:pl-28">
      <SectionHead index="02" id="The rules" title="RULES PAY, NOT PEOPLE" />
      <div className="grid gap-x-12 gap-y-14 pr-6 sm:grid-cols-2 md:pr-12 lg:grid-cols-4">
        {RULES.map(([big, note]) => (
          <div key={big} className="border-t border-border/50 pt-6">
            <div className="font-display text-6xl text-foreground">{big}</div>
            <p className="mt-3 max-w-56 font-mono text-xs leading-relaxed text-muted-foreground">{note}</p>
          </div>
        ))}
      </div>
      <p className="mt-16 max-w-2xl pr-6 font-mono text-xs leading-relaxed text-muted-foreground">
        The requester never approves or rejects work. Payout decisions follow the published algorithm, every threshold is in the
        open, and every payment is a Fiber payment whose preimage is the worker&apos;s receipt.
      </p>
    </section>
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
    <section id="live" className="relative py-32 pl-6 md:pl-28">
      <SectionHead index="03" id="Live" title="THIS DEPLOYMENT, RIGHT NOW" />
      <div className="grid gap-px bg-border/40 pr-6 sm:grid-cols-2 md:pr-12 lg:grid-cols-5">
        {items.map(([v, label]) => (
          <div key={label} className="bg-background p-8">
            <div className="font-display text-6xl tabular text-accent">{v}</div>
            <p className="mt-3 font-mono text-[11px] uppercase leading-relaxed tracking-widest text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <p className="mt-6 pr-6 font-mono text-[10px] uppercase tracking-widest text-muted-foreground/70">
        Read from this server&apos;s database · CKB testnet · no real funds
      </p>
    </section>
  );
}

const PRINCIPLES = [
  { n: "01", parts: [{ t: "PAY FIRST", h: true }, { t: ", RELEASE AFTER", h: false }], d: "A result reaches the requester only after the Fiber payment for it has succeeded and the platform holds its preimage.", right: false },
  { n: "02", parts: [{ t: "RULES ", h: false }, { t: "OVER DISCRETION", h: true }], d: "Hidden gold items, rolling accuracy, audits and trust-weighted tiebreaks decide. Not a reviewer's mood.", right: true },
  { n: "03", parts: [{ t: "ZERO ", h: false }, { t: "WORKER FEES", h: true }], d: "No minimum withdrawal, no weekly cycle, no gift cards. Twenty items of work, one payment, seconds later.", right: false },
  { n: "04", parts: [{ t: "YOUR NODE", h: true }, { t: ", YOUR KEYS", h: false }], d: "Workers are paid into a Fiber node in their own browser. TaskFiber never holds a worker's money.", right: true },
];

function Principles() {
  return (
    <section id="principles" className="relative py-32 pl-6 pr-6 md:pl-28 md:pr-12">
      <SectionHead index="04" id="Principles" title="WHY FIBER" />
      <div className="space-y-24 md:space-y-32">
        {PRINCIPLES.map((p) => (
          <article key={p.n} className={cn("flex flex-col", p.right ? "items-end text-right" : "items-start text-left")}>
            <span className="mb-4 font-mono text-[10px] uppercase tracking-[0.3em] text-muted-foreground">{p.n}</span>
            <h3 className="font-display text-4xl leading-none tracking-tight md:text-6xl lg:text-8xl">
              {p.parts.map((part, i) =>
                part.h ? (
                  <HighlightText key={i} parallaxSpeed={0.6}>
                    {part.t}
                  </HighlightText>
                ) : (
                  <span key={i}>{part.t}</span>
                ),
              )}
            </h3>
            <p className="mt-6 max-w-md font-mono text-sm leading-relaxed text-muted-foreground">{p.d}</p>
            <div className="mt-8 h-px w-24 bg-border md:w-48" />
          </article>
        ))}
      </div>
    </section>
  );
}

function Colophon() {
  return (
    <section id="colophon" className="relative border-t border-border/30 py-24 pl-6 pr-6 md:pl-28 md:pr-12">
      <div className="grid gap-12 md:grid-cols-4">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">05 / Colophon</span>
          <div className="mt-4 font-display text-5xl">TASKFIBER</div>
          <p className="mt-3 font-mono text-xs text-muted-foreground">by TEX Labs, for the Fiber Network Product Hackathon.</p>
        </div>
        <div className="space-y-2 font-mono text-xs text-muted-foreground">
          <div className="text-[10px] uppercase tracking-widest text-foreground">Real</div>
          <p>Fiber payments on CKB testnet: funding, every batch payout, refunds. The platform&apos;s own fnn v0.10.1 node and a Fiber node in each visitor&apos;s browser.</p>
        </div>
        <div className="space-y-2 font-mono text-xs text-muted-foreground">
          <div className="text-[10px] uppercase tracking-widest text-foreground">Not real</div>
          <p>No mainnet money. Testnet CKB for reserves comes from TaskFiber&apos;s grant wallet. Demo datasets are samples; simulated workers are labelled as bots.</p>
        </div>
        <div className="space-y-2 font-mono text-xs">
          <div className="text-[10px] uppercase tracking-widest text-foreground">Go</div>
          <Link className="block text-muted-foreground hover:text-accent" href="/work">Work →</Link>
          <Link className="block text-muted-foreground hover:text-accent" href="/requester">Request →</Link>
          <Link className="block text-muted-foreground hover:text-accent" href="/admin">Operator →</Link>
        </div>
      </div>
    </section>
  );
}

export function Landing() {
  return (
    <main className="relative min-h-screen">
      <SideNav />
      <div className="grid-bg fixed inset-0 opacity-30" aria-hidden="true" />
      <div className="relative z-10">
        <Hero />
        <Flow />
        <Rules />
        <Live />
        <Principles />
        <Colophon />
      </div>
    </main>
  );
}
