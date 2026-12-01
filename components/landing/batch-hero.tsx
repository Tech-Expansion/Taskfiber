"use client";

import { cn } from "~/lib/utils";

/**
 * The landing page's hero object, in the place of the template's glowing product image: one batch as TaskFiber pays
 * it, 18 real items and 2 hidden checks on a plate tilted in 3D (CSS perspective), with the payment that follows.
 * It glows red and pulses like the template's image. `step` follows the four steps of the flow (0 fund, 1 qualify,
 * 2 label, 3 paid).
 */
const TILES = 20;
const GOLD = new Set([6, 13]);

export function BatchHero({ step }: { step: number }) {
  const filled = step >= 3 ? TILES : step === 2 ? 12 : 0;
  const caption = ["Budget funded over Fiber", "8 of 10 to qualify", "18 items + 2 hidden checks", "+10 CKB, paid in seconds"][step] ?? "";
  return (
    <div className="animate-pulse-scale relative mx-auto aspect-[4/5] w-full max-w-[460px] transition-transform duration-500 hover:scale-110" aria-hidden="true">
      <div
        className="absolute inset-0 [perspective:1100px]"
        style={{ filter: "drop-shadow(0 0 40px rgb(239 68 68 / 0.75)) drop-shadow(0 0 90px rgb(239 68 68 / 0.45))" }}
      >
        <div className="absolute left-1/2 top-[52%] w-[82%] [transform-style:preserve-3d] [transform:translate(-50%,-50%)_rotateX(56deg)_rotateZ(-38deg)]">
          <div className="grid grid-cols-5 gap-3 rounded-[1.6rem] border border-white/40 bg-gradient-to-br from-[#2a2350] via-[#1a1538] to-[#0d0b20] p-5 shadow-[0_30px_60px_rgb(0_0_0/0.6)]">
            {Array.from({ length: TILES }, (_, i) => {
              const gold = GOLD.has(i);
              const on = i < filled || (gold && step >= 2);
              return (
                <div
                  key={i}
                  className={cn(
                    "aspect-square rounded-lg border transition-all duration-700",
                    gold && step >= 2
                      ? "border-red-300 bg-red-500/80 shadow-[0_0_18px_rgb(239_68_68/0.9)]"
                      : on
                        ? "border-white/80 bg-white shadow-[0_6px_0_rgb(123_107_168/0.9)]"
                        : step === 1 && i < 10
                          ? "border-white/60 bg-white/25"
                          : "border-white/25 bg-white/5",
                  )}
                  style={{ transitionDelay: `${i * 35}ms` }}
                />
              );
            })}
          </div>
        </div>
        <div
          className={cn(
            "absolute left-1/2 top-[10%] -translate-x-1/2 whitespace-nowrap rounded-full border-2 px-5 py-2.5 font-display text-sm uppercase transition-all duration-700",
            step >= 3 ? "border-white bg-white text-primary-foreground [text-shadow:none]" : "border-white/70 bg-[#100e24]/80 text-white",
          )}
        >
          {caption}
        </div>
      </div>
    </div>
  );
}
