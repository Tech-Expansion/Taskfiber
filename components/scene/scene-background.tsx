"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "~/components/app/theme";
import { mountScene, type SceneMode } from "~/components/scene/gl";
import { TRAILS } from "~/components/scene/trails";

/**
 * The 3D scene behind every page (landing, both apps, the operator view): our own WebGL light trails (see trails.ts),
 * drawn in this page, so it works in every browser TaskFiber supports and keeps the page cross-origin isolated (the
 * browser Fiber node needs that). It sits in the root layout, so it survives client-side navigation.
 *
 * Under it, a static fallback in the same colours shows while WebGL starts, and stays where WebGL is missing or its
 * context is lost. Visitors who prefer reduced motion get one still frame. The canvas never takes clicks or focus.
 */
export function SceneBackground() {
  const host = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<SceneMode | "starting">("starting");
  // The light CKB theme has no scene: a quiet background, and no WebGL running for nothing.
  const light = useTheme() === "ckb";

  useEffect(() => {
    if (light) return;
    const el = host.current;
    if (!el) return;
    // A fresh canvas per mount: a canvas whose context was released cannot get a new one.
    const canvas = document.createElement("canvas");
    canvas.dataset.scene = "";
    canvas.setAttribute("aria-hidden", "true");
    canvas.tabIndex = -1;
    canvas.className = "pointer-events-none absolute inset-0 block h-full w-full";
    el.append(canvas);
    const dispose = mountScene(canvas, TRAILS, setMode);
    return () => {
      dispose();
      canvas.remove();
    };
  }, [light]);

  if (light) return <div aria-hidden="true" data-scene-root="" data-scene-mode="light" className="scene-light pointer-events-none fixed inset-0 -z-10" />;

  return (
    <div aria-hidden="true" data-scene-root="" data-scene-mode={mode} className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="scene-fallback absolute inset-0" />
      <div ref={host} className={`absolute inset-0 motion-safe:transition-opacity motion-safe:duration-[1200ms] ${mode === "animate" || mode === "still" ? "opacity-100" : "opacity-0"}`} />
      {/*
        Scrim: keeps text that sits on the scene readable wherever a bright trail passes behind it. Heavier on the left,
        where the landing page's copy sits.
      */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#03040c]/60 via-[#03040c]/40 to-[#03040c]/25" />
    </div>
  );
}
