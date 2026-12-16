"use client";

import { useState } from "react";
import { toast } from "sonner";
import { KeyRound, Plus } from "lucide-react";
import { Btn, CopyValue, Field, Input, Modal, Notice, usePoll } from "~/components/app/kit";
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
 * The account's API keys, as the big developer consoles do it: the keys as a list and one
 * "Create new key" button. The button opens a dialog that asks for a name; after "Create key" the same dialog shows the
 * key once, with a copy button and how to send it, until "Done". Rows stack their facts, so a narrow column never cuts
 * them off.
 */
export function KeysPanel({ readOnly, origin }: { readOnly: boolean; origin: string }) {
  const { data, error, reload } = usePoll(() => api<{ keys: KeyRow[] }>("/api/me/api-keys").then((r) => r.keys), 30_000);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ key: string; name: string } | null>(null);
  const active = data?.filter((k) => !k.revokedAt) ?? [];
  const full = active.length >= MAX_KEYS;

  const close = () => {
    setOpen(false);
    setFresh(null);
    setName("");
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
    <div className="min-w-0 space-y-3" data-api-keys>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-white">
          Your keys <span className="ml-1 text-xs font-normal text-muted-foreground tabular">{active.length} of {MAX_KEYS}</span>
        </span>
        {!readOnly && (
          <Btn tone="primary" size="sm" onClick={() => setOpen(true)} disabled={full} title={full ? "Revoke a key to make a new one" : undefined}>
            <Plus className="size-4" aria-hidden="true" /> Create new key
          </Btn>
        )}
      </div>
      {error && <Notice tone="error">Could not load your keys: {error}.</Notice>}

      <ul className="divide-y divide-white/10 rounded-xl border border-white/10" aria-label="Your API keys">
        {data?.length === 0 && (
          <li className="flex items-center gap-3 px-4 py-4 text-sm text-muted-foreground">
            <KeyRound className="size-4 shrink-0" aria-hidden="true" /> No keys yet. Create one to call the API.
          </li>
        )}
        {data?.map((k) => (
          <li key={k.id} className="flex min-w-0 items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span className={k.revokedAt ? "truncate text-sm text-muted-foreground line-through" : "truncate text-sm font-medium text-white"}>{k.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{k.prefix}…</span>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Created {ago(k.createdAt)} · {k.lastUsedAt ? `last used ${ago(k.lastUsedAt)}` : "never used"}
              </div>
            </div>
            {k.revokedAt ? (
              <span className="shrink-0 text-xs text-muted-foreground">Revoked</span>
            ) : (
              !readOnly && (
                <Btn tone="ghost" size="sm" className="shrink-0" aria-label={`Revoke ${k.name}`} onClick={() => void revoke(k)}>
                  Revoke
                </Btn>
              )
            )}
          </li>
        ))}
      </ul>

      <Modal open={open} onClose={close} title={fresh ? "Save your key" : "Create new key"}>
        {fresh ? (
          <div className="min-w-0 space-y-4" data-new-key>
            <p className="text-sm text-muted-foreground">&quot;{fresh.name}&quot; is ready. Copy it now: for your safety it is shown only once.</p>
            <div className="flex min-w-0 items-start gap-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5">
              <code className="min-w-0 flex-1 break-all font-mono text-sm leading-relaxed text-white">{fresh.key}</code>
              <CopyValue value={fresh.key} display="Copy" className="shrink-0 font-sans" />
            </div>
            <SamplePanel label="try it" code={`curl ${origin}/api/projects \\\n  -H "Authorization: Bearer ${fresh.key}"`} />
            <div className="flex justify-end">
              <Btn tone="primary" size="sm" onClick={close}>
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
            <p className="text-sm text-muted-foreground">It acts as your account. Keep it with your code, like a password.</p>
            <Field label="Name">
              <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. labelling pipeline" maxLength={60} aria-label="Key name" />
            </Field>
            <div className="flex justify-end gap-2">
              <Btn tone="ghost" size="sm" type="button" onClick={close}>
                Cancel
              </Btn>
              <Btn tone="primary" size="sm" type="submit" disabled={busy || !name.trim()}>
                {busy ? "Creating" : "Create key"}
              </Btn>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
