import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

/**
 * The CKB token's mark, so amounts read at a glance: the official Nervos symbol from nervosnetwork/ckb-explorer-frontend
 * (public/images/tokens/ckb_token.svg, MIT, copy in public/brand/), its two polygons unmodified and black as published
 * (the Nervos media kit: "don't edit, change, distort, recolor"), on a light disc so it shows on TaskFiber's dark UI, as
 * Neuron's token tile does. It is named "CKB" for screen readers. Sized to the text around it (1em).
 */
export function CkbMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 260 260" role="img" aria-label="CKB" className={cn("inline-block size-[0.95em] shrink-0 align-[-0.12em]", className)}>
      <title>CKB</title>
      <circle cx="130" cy="130" r="122" fill="#f4f4f5" stroke="var(--ckb-mark-ring, #f4f4f5)" strokeWidth="16" />
      <g transform="translate(52.1 52.6) scale(0.75)" fill="#000">
        <polygon points="0,0 0,206.3 53.2,206.3 53.2,93.9 93.9,93.9" />
        <polygon points="154.5,0 154.5,112.4 113.8,112.4 207.7,206.3 207.7,0" />
      </g>
    </svg>
  );
}

/** An amount of CKB: the number, then the mark. */
export function CkbAmount({ value, className }: { value: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-[0.3em] whitespace-nowrap", className)}>
      <span>{value}</span>
      <CkbMark />
    </span>
  );
}

export type AmountCurrency = "CKB" | "RUSD";

/**
 * An amount in a project's currency: CKB with its mark (CkbAmount), RUSD with its name in small letters (TaskFiber
 * shows no Stable++ logo: it has no licence to).
 */
export function Amount({ value, currency = "CKB", className }: { value: ReactNode; currency?: AmountCurrency | string; className?: string }) {
  if (currency !== "RUSD") return <CkbAmount value={value} className={className} />;
  return (
    <span className={cn("inline-flex items-baseline gap-[0.3em] whitespace-nowrap", className)}>
      <span>{value}</span>
      <span className="text-[0.75em] font-semibold tracking-wide text-emerald-300/90">RUSD</span>
    </span>
  );
}
