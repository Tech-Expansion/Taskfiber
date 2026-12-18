"use client";

import { toast } from "sonner";
import { Btn, Panel } from "~/components/app/kit";
import type { ResultRow } from "~/components/requester/project-dashboard";
import { api, errorText } from "~/lib/api";

export function ReviewPanel({ rows, labelSet, onDone }: { rows: ResultRow[]; labelSet: string[]; onDone: () => void }) {
  const decide = async (itemId: string, label: string) => {
    try {
      await api(`/api/items/${itemId}/review`, { body: { label } });
      onDone();
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  return (
    <Panel label={`Needs your review · ${rows.length}`}>
      <div className="space-y-5">
        {rows.map((r) => (
          <div key={r.itemId} className="space-y-2 border-b border-white/10 pb-4">
            <div className="text-sm">
              {r.payload.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.payload.image} alt="" className="h-32 w-auto" />
              ) : (
                r.payload.prompt
              )}
            </div>
            <div className="text-xs text-muted-foreground">Workers said: {r.labels?.map((l) => `${l.worker} → ${l.value}`).join(" · ")}</div>
            <div className="flex flex-wrap gap-2">
              {labelSet.map((l) => (
                <Btn key={l} size="sm" onClick={() => void decide(r.itemId, l)}>
                  {l}
                </Btn>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
