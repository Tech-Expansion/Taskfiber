import type { DotTone } from "~/components/app/kit";

/** The browser node's state as a dot colour and a short text (header button, node card). */
export function nodeTone(phase: string, connected: boolean): DotTone {
  if (phase === "running") return connected ? "ok" : "warn";
  if (phase === "starting") return "busy";
  if (phase === "failed") return "bad";
  return "idle";
}

export function nodeText(phase: string, connected: boolean): string {
  if (phase === "running") return connected ? "Node online" : "Node connecting";
  if (phase === "starting") return "Node starting";
  if (phase === "other-tab") return "Node in other tab";
  if (phase === "failed") return "Node failed";
  return "Node locked";
}
