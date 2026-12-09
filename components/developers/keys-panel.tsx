"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Btn, CopyValue, Field, Help, Input, Notice, Panel, StatusBadge, usePoll } from "~/components/app/kit";
import { CodeBlock } from "~/components/developers/code-block";
import { api, errorText } from "~/lib/api";
import { ago } from "~/lib/format";

interface KeyRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

const MAX_KEYS = 5;

/**
 * The account's API keys, kept short: one "Create new key" button; pressing it asks for a name;
 * after that the new key is shown once, with how to send it, until "Done". The list below shows each key's prefix and
 * last use, with Revoke.
 */
export function KeysPanel({ readOnly, origin }: { readOnly: boolean; origin: string }) {
  const { data, error, reload } = usePoll(() => api<{ keys: KeyRow[] }>("/api/me/api-keys").then((r) => r.keys), 30_000);
  const [step, setStep] = useState<"idle" | "naming" | "made">("idle");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ key: string; name: string } | null>(null);
  const active = data?.filter((k) => !k.revokedAt) ?? [];
  const full = active.length >= MAX_KEYS;

  const create = async () => {
    setBusy(true);
    try {
      const r = await api<{ key: string; record: KeyRow }>("/api/me/api-keys", { method: "POST", body: { name: name.trim() } });
      setFresh({ key: r.key, name: r.record.name });
      setStep("made");
      setName("");
      reload();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (k: KeyRow) => {
    if (!confirm(`Revoke "${k.name}" (${k.prefix}…)? Anything that uses it stops working at once.`)) return;
    try {
      await api(`/api/me/api-keys/${k.id}`, { method: "DELETE" });
      if (fresh && fresh.key.startsWith(k.prefix)) {
        setFresh(null);
        setStep("idle");
      }
      toast.success("Key revoked");
      reload();
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  return (
    <Panel
      className="min-w-0"
      label={
        <span className="inline-flex items-center gap-1.5">
          API keys
          <Help align="left">
            A key acts as your account. Keys cannot make other keys, change the webhook, or swap your Fiber node. Up to {MAX_KEYS} at a time; we keep
            only a hash of each.
          </Help>
        </span>
      }
      right={<span className="text-xs text-muted-foreground tabular">{active.length} of {MAX_KEYS}</span>}
    >
      {error && <Notice tone="error">Could not load your keys: {error}.</Notice>}

      {!readOnly && step === "idle" && (
        <Btn tone="primary" size="sm" onClick={() => setStep("naming")} disabled={full}>
          <Plus className="size-4" aria-hidden="true" /> Create new key
        </Btn>
      )}
      {full && step === "idle" && <p className="mt-2 text-xs text-muted-foreground">Revoke a key to make a new one.</p>}

      {step === "naming" && (
        <form
          className="space-y-3 rounded-xl border border-white/10 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <Field label="Key name" hint="So you know where it is used, e.g. labelling pipeline.">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="labelling pipeline" maxLength={60} />
          </Field>
          <div className="flex gap-2">
            <Btn tone="primary" size="sm" type="submit" disabled={busy || !name.trim()}>
              {busy ? "Creating" : "Create key"}
            </Btn>
            <Btn tone="ghost" size="sm" type="button" onClick={() => setStep("idle")}>
              Cancel
            </Btn>
          </div>
        </form>
      )}

      {step === "made" && fresh && (
        <div className="space-y-3 rounded-xl border border-emerald-400/30 bg-emerald-400/5 p-4" data-new-key>
          <div className="text-sm font-semibold text-white">Key &quot;{fresh.name}&quot; created</div>
          <p className="text-xs text-muted-foreground">Copy it now: it is shown only once.</p>
          <CopyValue value={fresh.key} className="text-sm" />
          <CodeBlock label="use it" code={`curl -s ${origin}/api/projects \\\n  -H "Authorization: Bearer ${fresh.key}"`} />
          <Btn size="sm" tone="outline" onClick={() => setStep("idle")}>
            Done
          </Btn>
        </div>
      )}

      {(data?.length ?? 0) > 0 && (
        <ul className="mt-4 divide-y divide-white/10 border-t border-white/10" data-api-keys>
          {data?.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div className="min-w-0">
                <div className={k.revokedAt ? "truncate text-sm text-muted-foreground line-through" : "truncate text-sm text-white"}>{k.name}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  <span className="font-mono">{k.prefix}…</span> · {k.lastUsedAt ? `used ${ago(k.lastUsedAt)}` : "never used"}
                </div>
              </div>
              {k.revokedAt ? (
                <StatusBadge tone="idle">Revoked</StatusBadge>
              ) : (
                !readOnly && (
                  <Btn tone="ghost" size="sm" aria-label={`Revoke ${k.name}`} onClick={() => void revoke(k)}>
                    Revoke
                  </Btn>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
