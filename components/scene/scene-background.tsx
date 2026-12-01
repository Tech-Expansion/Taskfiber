"use client";

import { useEffect, useRef } from "react";

/**
 * The 3D background of every page: the Spline scene of the team's template ("motion trails", modern-landing-page.zip,
 * app/page.tsx there), embedded as the template does, in an iframe from Spline's servers.
 *
 * TaskFiber's pages are cross-origin isolated (next.config.mjs) for the browser Fiber node, and Spline sends no
 * COEP/CORP headers, so a plain iframe is blocked. A credentialless iframe is allowed and keeps the page isolated
 * (measured in Chrome on 2026-12-01). Browsers without
 * credentialless iframes (Firefox, Safari) keep the static fallback, and so does reduced motion.
 *
 * The layer lives in the root layout, so it survives client-side navigation. It never takes clicks, focus or scroll.
 */
export const SCENE_URL = "https://my.spline.design/motiontrails-mQJiWP02BoJRJj7QScWZ8Yil/";

export function SceneBackground() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || !("credentialless" in HTMLIFrameElement.prototype)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frame = document.createElement("iframe") as HTMLIFrameElement & { credentialless: boolean };
    // Must be set before src: the navigation starts when src is set.
    frame.credentialless = true;
    frame.dataset.scene = "";
    frame.title = "Decorative 3D background";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    // No referrer: Spline does not need to learn which TaskFiber page (project ids) the visitor is on.
    frame.referrerPolicy = "no-referrer";
    frame.className = "pointer-events-none absolute inset-0 h-full w-full border-0 opacity-0 transition-opacity duration-[1500ms]";
    frame.addEventListener("load", () => frame.classList.replace("opacity-0", "opacity-100"), { once: true });
    frame.src = SCENE_URL;
    el.append(frame);
    return () => frame.remove();
  }, []);
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="scene-fallback absolute inset-0" />
      <div ref={host} className="absolute inset-0" />
      {/*
        A scrim over the scene, darker on the left where the text starts and light on the right where the scene's lines are
        brightest. On the scene it is barely visible; if Spline fails and Chrome shows its light-grey error page, it keeps
        white text readable (with the text halo in globals.css; checked by scripts/e2e/scene-check.mjs).
      */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#03040c]/60 via-[#03040c]/40 to-[#03040c]/25" />
    </div>
  );
}
