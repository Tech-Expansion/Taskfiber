import type { ReactNode } from "react";

/**
 * The worker and requester apps' page frame. The header, the account and the browser Fiber node come from the root
 * layout (app/layout.tsx), the same on every page of the site.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-x-clip">
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-8 md:px-8">{children}</main>
    </div>
  );
}
