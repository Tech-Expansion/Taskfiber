"use client";

import { useEffect, useRef, useState } from "react";
import { KNOT } from "~/components/landing/knot";
import { mountScene, type SceneMode } from "~/components/scene/gl";
import { cn } from "~/lib/utils";

/**
 * The landing page's hero object: a knot of glowing fibers with payments running along them (knot.ts), in WebGL. With
 * a mouse it leans toward the pointer; on touch screens it sways by itself. It stops drawing while scrolled out of
 * view. Reduced motion: one still frame. Without WebGL: the soft glow alone.
 */
export function FiberKnot({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<SceneMode | "starting">("starting");

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const canvas = document.createElement("canvas");
    canvas.dataset.knot = "";
    canvas.setAttribute("aria-hidden", "true");
    canvas.tabIndex = -1;
    canvas.className = "pointer-events-none absolute inset-0 block h-full w-full";
    el.append(canvas);

    const fine = window.matchMedia("(pointer: fine)").matches;
    const target = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    const onPointer = (e: PointerEvent) => {
      target.x = (e.clientX / window.innerWidth) * 2 - 1;
      target.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    if (fine) window.addEventListener("pointermove", onPointer, { passive: true });

    let pointerLoc: { prog: WebGLProgram | null; loc: WebGLUniformLocation | null } = { prog: null, loc: null };
    let inView = true;
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([e]) => (inView = e?.isIntersecting ?? true)) : null;
    io?.observe(el);

    const dispose = mountScene(
      canvas,
      {
        ...KNOT,
        paused: () => !inView,
        uniforms: (gl, prog, time) => {
          if (!fine) {
            target.x = Math.sin(time * 0.3) * 0.5;
            target.y = Math.cos(time * 0.23) * 0.35;
          }
          now.x += (target.x - now.x) * 0.06;
          now.y += (target.y - now.y) * 0.06;
          // A restored context brings a new program, so the location is looked up again for it.
          if (pointerLoc.prog !== prog) pointerLoc = { prog, loc: gl.getUniformLocation(prog, "u_pointer") };
          gl.uniform2f(pointerLoc.loc, now.x, now.y);
        },
      },
      setMode,
    );
    return () => {
      dispose();
      io?.disconnect();
      window.removeEventListener("pointermove", onPointer);
      canvas.remove();
    };
  }, []);

  return (
    <div aria-hidden="true" data-knot-mode={mode} className={cn("pointer-events-none relative aspect-square w-full", className)}>
      <div className="absolute inset-[12%] rounded-full bg-[radial-gradient(circle,rgb(239_68_68/0.28),rgb(123_107_168/0.12)_45%,transparent_70%)] blur-2xl" />
      <div ref={host} className={cn("absolute inset-0 motion-safe:transition-opacity motion-safe:duration-1000", mode === "animate" || mode === "still" ? "opacity-100" : "opacity-0")} />
    </div>
  );
}
