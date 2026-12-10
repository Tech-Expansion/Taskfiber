import type { ReactNode } from "react";
import { RequesterShell } from "~/components/requester/requester-shell";

/** Every Request page shares one frame: the section's links and the requester's projects (RequesterShell). */
export default function RequesterLayout({ children }: { children: ReactNode }) {
  return <RequesterShell>{children}</RequesterShell>;
}
