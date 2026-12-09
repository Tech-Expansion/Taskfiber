"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Btn, CopyValue, Field, Input, Notice, usePoll } from "~/components/app/kit";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { api, errorText } from "~/lib/api";
import { ago } from "~/lib/format";
import { SamplePanel } from "./code-panel";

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
 * The account's API keys, as the big consoles do it: a table of keys and one
 * "Create new key" button. The button opens a dialog that asks for a name; after "Create" the same dialog shows the key
 * once, with a copy button and how to send it, until "Done".
 */
export function KeysPanel({ readOnly, origin }: { readOnly: boolean; origin: string }) {
  const { data, error, reload } = usePoll(() => api<{ keys: KeyRow[] }>("/api/me/api-keys").then((r) => r.keys), 30_000);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ key: string; name: string } | null>(null);
  const active = data?.filter((k) => !k.revokedAt) ?? [];
  const full = active.length >= MAX_KEYS;

  const close = (o: boolean) => {
    setOpen(o);
    if (!o) {
      setFresh(null);
      setName("");
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      const r = await api<{ key: string; record: KeyRow }>("/api/me/api-keys", { method: "POST", body: { name: name.trim() } });
      setFresh({ key: r.key, name: r.record.name });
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
      toast.success("Key revoked");
      reload();
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  return (
    <div className="space-y-3" data-api-keys>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground tabular">
          {active.length} of {MAX_KEYS} keys
        </span>
        {!readOnly && (
          <Btn tone="primary" size="sm" onClick={() => setOpen(true)} disabled={full} title={full ? "Revoke a key to make a new one" : undefined}>
            <Plus className="size-4" aria-hidden="true" /> Create new key
          </Btn>
        )}
      </div>
      {error && <Notice tone="error">Could not load your keys: {error}.</Notice>}

      <div className="overflow-x-auto rounded-xl border border-white/10" tabIndex={0} role="region" aria-label="Your API keys">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-white/10">
              <th className="px-4 py-2.5 font-semibold">Name</th>
              <th className="py-2.5 pr-4 font-semibold">Key</th>
              <th className="py-2.5 pr-4 font-semibold">Created</th>
              <th className="py-2.5 pr-4 font-semibold">Last used</th>
              <th className="py-2.5 pr-4" />
            </tr>
          </thead>
          <tbody>
            {data?.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-4 text-muted-foreground">
                  No keys yet.
                </td>
              </tr>
            )}
            {data?.map((k) => (
              <tr key={k.id} className="border-b border-white/10 last:border-0">
                <td className={k.revokedAt ? "px-4 py-2.5 text-muted-foreground line-through" : "px-4 py-2.5 text-white"}>{k.name}</td>
                <td className="py-2.5 pr-4 font-mono text-xs text-white/75">{k.prefix}…</td>
                <td className="py-2.5 pr-4 text-xs text-muted-foreground">{ago(k.createdAt)}</td>
                <td className="py-2.5 pr-4 text-xs text-muted-foreground">{k.lastUsedAt ? ago(k.lastUsedAt) : "Never"}</td>
                <td className="py-1.5 pr-2 text-right">
                  {k.revokedAt ? (
                    <span className="text-xs text-muted-foreground">Revoked</span>
                  ) : (
                    !readOnly && (
                      <Btn tone="ghost" size="sm" aria-label={`Revoke ${k.name}`} onClick={() => void revoke(k)}>
                        Revoke
                      </Btn>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="grid-cols-1 border-white/15 bg-card text-white sm:max-w-lg [text-shadow:none]">
          {fresh ? (
            <div className="min-w-0 space-y-4" data-new-key>
              <DialogTitle className="text-lg font-semibold">Save your key</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                &quot;{fresh.name}&quot; is ready. Copy it now: for your safety it is shown only once.
              </DialogDescription>
              <div className="flex items-start gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5">
                <code className="min-w-0 flex-1 break-all font-mono text-sm text-white">{fresh.key}</code>
                <CopyValue value={fresh.key} display="Copy" className="shrink-0 font-sans" />
              </div>
              <SamplePanel label="use it" code={`curl ${origin}/api/projects \\\n  -H "Authorization: Bearer ${fresh.key}"`} />
              <div className="flex justify-end">
                <Btn tone="primary" size="sm" onClick={() => close(false)}>
                  Done
                </Btn>
              </div>
            </div>
          ) : (
            <form
              className="min-w-0 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <DialogTitle className="text-lg font-semibold">Create new key</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">It acts as your account. Keep it with your code, like a password.</DialogDescription>
              <Field label="Name">
                <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. labelling pipeline" maxLength={60} aria-label="Key name" />
              </Field>
              <div className="flex justify-end gap-2">
                <Btn tone="ghost" size="sm" type="button" onClick={() => close(false)}>
                  Cancel
                </Btn>
                <Btn tone="primary" size="sm" type="submit" disabled={busy || !name.trim()}>
                  {busy ? "Creating" : "Create key"}
                </Btn>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
