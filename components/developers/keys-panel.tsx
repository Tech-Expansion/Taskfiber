"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Btn, CopyValue, Input, Notice, Panel, Tag, usePoll } from "~/components/app/kit";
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

/** The account's API keys: make one (shown once), see when each was last used, revoke. */
export function KeysPanel({ readOnly }: { readOnly: boolean }) {
  const { data, error, reload } = usePoll(() => api<{ keys: KeyRow[] }>("/api/me/api-keys").then((r) => r.keys), 30_000);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ key: string; name: string } | null>(null);
  const active = data?.filter((k) => !k.revokedAt) ?? [];

  const create = async () => {
    setBusy(true);
    try {
      const r = await api<{ key: string; record: KeyRow }>("/api/me/api-keys", { method: "POST", body: { name: name.trim() } });
      setFresh({ key: r.key, name: r.record.name });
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
      if (fresh && fresh.key.startsWith(k.prefix)) setFresh(null);
      toast.success("Key revoked");
      reload();
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  return (
    <Panel className="min-w-0" label="API keys" right={<span className="text-xs text-muted-foreground tabular">{active.length} of 5</span>}>
      <p className="text-sm leading-relaxed text-muted-foreground">
        A key acts as your account: send it as <code className="font-mono text-white/85">Authorization: Bearer tfk_…</code>. Keys cannot make
        other keys, change the webhook, or swap your Fiber node for another.
      </p>
      {error && (
        <Notice tone="error" className="mt-4">
          Could not load your keys: {error}. Trying again every 30 seconds.
        </Notice>
      )}
      {fresh && (
        <Notice tone="ok" title={`Key "${fresh.name}" created`} className="mt-4">
          <span className="block">Copy it now. It is shown only once; we keep only its hash.</span>
          <CopyValue value={fresh.key} className="mt-2" />
        </Notice>
      )}
      {!readOnly && (
        <form
          className="mt-5 flex flex-col gap-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. labelling pipeline" maxLength={60} aria-label="Key name" className="sm:flex-1" />
          <Btn tone="primary" type="submit" disabled={busy || active.length >= 5}>
            {busy ? "Creating" : "Create key"}
          </Btn>
        </form>
      )}
      <ul className="mt-5 divide-y divide-white/10 border-t border-white/10" data-api-keys>
        {data?.length === 0 && <li className="py-4 text-sm text-muted-foreground">No keys yet.</li>}
        {data?.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0">
              <div className={k.revokedAt ? "truncate text-sm text-muted-foreground line-through" : "truncate text-sm text-white"}>{k.name}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                <span className="font-mono">{k.prefix}…</span> · made {ago(k.createdAt)} · {k.lastUsedAt ? `used ${ago(k.lastUsedAt)}` : "never used"}
              </div>
            </div>
            {k.revokedAt ? (
              <Tag tone="idle">Revoked</Tag>
            ) : (
              !readOnly && (
                <Btn tone="danger" size="sm" aria-label={`Revoke ${k.name}`} onClick={() => void revoke(k)}>
                  Revoke
                </Btn>
              )
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
