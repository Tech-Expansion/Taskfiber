import { AlertTriangle, CircleCheck, CircleX, LoaderCircle, Lock, type LucideIcon } from "lucide-react";
import type { DotTone } from "~/components/app/kit";
import { cn } from "~/lib/utils";

/**
 * The node's state on a phone's header, where there is no room for words: a shape per state as well as a colour, so it
 * does not rely on colour alone (WCAG 1.4.1). Desktop headers show the words.
 */
export const NODE_STATE_SHAPE: Record<DotTone, LucideIcon> = {
  ok: CircleCheck,
  warn: AlertTriangle,
  bad: CircleX,
  idle: Lock,
  busy: LoaderCircle,
};

const COLOUR: Record<DotTone, string> = {
  ok: "text-emerald-400",
  warn: "text-amber-400",
  bad: "text-red-400",
  idle: "text-white/60",
  busy: "text-sky-300 motion-safe:animate-spin",
};

export function NodeStateShape({ tone, className }: { tone: DotTone; className?: string }) {
  const Icon = NODE_STATE_SHAPE[tone];
  return <Icon aria-hidden="true" className={cn("size-4", COLOUR[tone], className)} />;
}
