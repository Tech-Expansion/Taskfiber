"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { BrowserNodeConfig } from "@/lib/wallets/fiber-browser/config";
import { loadFiber } from "@/lib/wallets/fiber-browser/fiber-loader";
import { BrowserNodeController, type NodeState } from "@/lib/wallets/fiber-browser/node-controller";
import { acquireNodeLock } from "@/lib/wallets/fiber-browser/node-lock";
import { WAIT_ASYNC_PRELUDE, isWebKitEngine, withWorkerPrelude } from "~/lib/webkit-wait-async";

/**
 * The page's one node controller and its state; the node stops when the page unmounts. The same as CKBolt's hook
 * (vendor/ckbolt/web/components/app/fiber-node/use-node-controller.ts, kept byte for byte), except that on WebKit
 * (Safari, every iPhone browser) fiber-js is loaded with the Atomics.waitAsync re-check in its workers
 * (lib/webkit-wait-async.ts): without it the node can stall for good.
 */
export function useNodeController(config: BrowserNodeConfig): { controller: BrowserNodeController; state: NodeState } {
  const [controller] = useState(
    () =>
      new BrowserNodeController({
        config,
        load: () => (isWebKitEngine(navigator.userAgent) ? withWorkerPrelude(WAIT_ASYNC_PRELUDE, loadFiber) : loadFiber()),
        lock: (name) => acquireNodeLock(name),
      }),
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  useEffect(
    () => () => {
      void controller.stop();
    },
    [controller],
  );
  return { controller, state };
}
