"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "~/lib/utils";

/**
 * The site's two looks: "dark" (the template's, the default) and "CKB" (light, CKB green). The choice
 * is kept in localStorage and set as a class on <html> (globals.css html.ckb) by THEME_SCRIPT before the first paint,
 * so a light page never flashes dark.
 */
export type Theme = "dark" | "ckb";

export const THEME_KEY = "tf-theme";

/** Runs in <head> before the page paints (app/layout.tsx). */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="ckb"){var d=document.documentElement;d.classList.remove("dark");d.classList.add("ckb")}}catch(e){}`;

const listeners = new Set<() => void>();

function current(): Theme {
  return document.documentElement.classList.contains("ckb") ? "ckb" : "dark";
}

export function setTheme(theme: Theme): void {
  const html = document.documentElement;
  html.classList.toggle("ckb", theme === "ckb");
  html.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
  for (const l of listeners) l();
}

/** The current theme; "dark" on the server and while the page hydrates. */
export function useTheme(): Theme {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    current,
    () => "dark",
  );
}

/** Dark | CKB in the header: both words on wide screens, one icon (the other theme's) on phones. */
export function ThemeToggle() {
  const theme = useTheme();
  const other: Theme = theme === "dark" ? "ckb" : "dark";
  const option = (t: Theme, label: string) => (
    <button
      type="button"
      onClick={() => setTheme(t)}
      aria-pressed={theme === t}
      className={cn(
        "rounded-full px-2.5 py-1 font-sans text-[11px] font-semibold uppercase tracking-wider transition-colors",
        theme === t ? "bg-white/12 text-white" : "text-muted-foreground hover:text-white",
      )}
    >
      {label}
    </button>
  );
  return (
    <>
      <div role="group" aria-label="Theme" className="hidden items-center gap-0.5 rounded-full border border-white/15 p-0.5 lg:flex">
        {option("dark", "Dark")}
        {option("ckb", "CKB")}
      </div>
      <button
        type="button"
        onClick={() => setTheme(other)}
        aria-label={other === "ckb" ? "Switch to the light CKB theme" : "Switch to the dark theme"}
        className="inline-flex min-h-11 min-w-9 items-center justify-center text-muted-foreground hover:text-white lg:hidden"
      >
        {theme === "dark" ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
      </button>
    </>
  );
}
