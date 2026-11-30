import type { ReactNode } from "react";
import { AccountProvider } from "~/components/app/account-provider";
import { AppHeader } from "~/components/app/app-header";
import { NodeProvider } from "~/components/node/node-provider";

/**
 * The worker and requester apps share one layout, so the browser Fiber node keeps running while the visitor moves
 * between their pages (client-side navigation keeps this tree mounted).
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AccountProvider>
      <NodeProvider>
        <div className="grid-bg pointer-events-none fixed inset-0 opacity-20" aria-hidden="true" />
        <div className="relative z-10 min-h-screen overflow-x-clip">
          <AppHeader />
          <main className="mx-auto max-w-7xl px-4 pb-24 pt-8 md:px-8">{children}</main>
        </div>
      </NodeProvider>
    </AccountProvider>
  );
}
