import type { ReactNode } from "react";
import { WorkShell } from "~/components/work/work-shell";

/** Every Work page shares one frame: the section's links, the browser Fiber node and the payout channel (WorkShell). */
export default function WorkLayout({ children }: { children: ReactNode }) {
  return <WorkShell>{children}</WorkShell>;
}
