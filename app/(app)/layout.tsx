import type { ReactNode } from "react";
import { AppHeader } from "~/components/app/app-header";

/**
 * The worker and requester apps share one layout with the header. The account and the browser Fiber node are provided
 * by the root layout (app/layout.tsx), so the node keeps running on every page of the site, not only these.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-x-clip">
      <AppHeader />
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-8 md:px-8">{children}</main>
    </div>
  );
}
