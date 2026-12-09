"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Btn, CopyValue, Field, Input, Notice, Panel, Tag, usePoll, type DotTone } from "~/components/app/kit";
import { api, errorText } from "~/lib/api";
import { ago } from "~/lib/format";

/** The secret comes in full only from saving a new webhook or making a new secret; after that, its last 4 characters. */
interface Webhook {
  url: string;
  secretHint: string;
  createdAt: number;
}

interface Delivery {
  id: string;
  type: string;
  status: "pending" | "delivered" | "failed";
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  createdAt: number;
  deliveredAt: number | null;
}

const STATUS: Record<Delivery["status"], { text: string; tone: DotTone }> = {
  pending: { text: "Pending", tone: "busy" },
  delivered: { text: "Delivered", tone: "ok" },
  failed: { text: "Failed", tone: "bad" },
};

/** The account's webhook: its URL, signing secret, a test event, and what was sent lately. */
export function WebhookPanel({ readOnly }: { readOnly: boolean }) {
  const { data, error, reload } = usePoll(() => api<{ webhook: Webhook | null; deliveries: Delivery[] }>("/api/me/webhook"), 5_000);
  const hook = data?.webhook ?? null;
  const [url, setUrl] = useState("");
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [freshSecret, setFreshSecret] = useState<string | null>(null);
  useEffect(() => {
    if (!edited) setUrl(hook?.url ?? "");
  }, [hook?.url, edited]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      const r = (await fn()) as { webhook?: { secret?: string } | null } | undefined;
      if (r?.webhook?.secret) setFreshSecret(r.webhook.secret);
      toast.success(done);
      setEdited(false);
      reload();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => act(() => api("/api/me/webhook", { method: "PUT", body: { url: url.trim() } }), hook ? "Webhook URL changed" : "Webhook saved");
  const test = () => act(() => api("/api/me/webhook/test", { method: "POST", body: {} }), "Test event queued: it is sent within a few seconds");
  const rotate = () => {
    if (!confirm("Make a new signing secret? The current one stops working at once: update your endpoint right after.")) return;
    void act(() => api("/api/me/webhook/rotate", { method: "POST", body: {} }), "New secret made");
  };
  const remove = () => {
    if (!confirm("Remove the webhook? Nothing more is sent, and events still waiting are dropped.")) return;
    setFreshSecret(null);
    void act(() => api("/api/me/webhook", { method: "DELETE" }), "Webhook removed");
  };

  return (
    <Panel className="min-w-0" label="Webhook" right={hook ? <Tag tone="ok">On</Tag> : <Tag tone="idle">Off</Tag>}>
      <p className="text-sm leading-relaxed text-muted-foreground">
        We POST signed JSON to your URL when a project is funded, results are released, an item needs your review, and the refund is
        on its way. Only events from the moment you set it are sent.
      </p>
      {error && (
        <Notice tone="error" className="mt-4">
          Could not load the webhook: {error}. Trying again every 5 seconds.
        </Notice>
      )}
      {!readOnly && (
        <form
          className="mt-5 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Endpoint URL" hint="https only. Addresses on private networks are refused.">
            <Input
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setEdited(true);
              }}
              placeholder="https://example.com/hooks/taskfiber"
              maxLength={500}
            />
          </Field>
          <Btn tone="primary" type="submit" disabled={busy || !url.trim() || url.trim() === hook?.url}>
            {hook ? "Change URL" : "Save webhook"}
          </Btn>
        </form>
      )}
      {hook && (
        <div className="mt-6 space-y-4 border-t border-white/10 pt-5">
          <div>
            <div className="font-sans font-semibold text-[11px] uppercase tracking-wider text-white">Signing secret</div>
            {freshSecret ? (
              <Notice tone="ok" className="mt-2">
                <span className="block">Copy it now and keep it with your endpoint. It is shown only once.</span>
                <CopyValue value={freshSecret} className="mt-2" />
              </Notice>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                <span className="font-mono text-xs text-white/70" data-secret-hint>
                  whsec_…{hook.secretHint}
                </span>
                <span className="block mt-1">Shown once when made. Lost it? Make a new secret.</span>
              </p>
            )}
          </div>
          {!readOnly && (
            <div className="flex flex-wrap gap-3">
              <Btn tone="outline" size="sm" disabled={busy} onClick={() => void test()}>
                Send test event
              </Btn>
              <Btn tone="ghost" size="sm" disabled={busy} onClick={rotate}>
                New secret
              </Btn>
              <Btn tone="danger" size="sm" disabled={busy} onClick={remove}>
                Remove
              </Btn>
            </div>
          )}
        </div>
      )}
      <div className="mt-6 border-t border-white/10 pt-5">
        <div className="font-sans font-semibold text-[11px] uppercase tracking-wider text-white">Recent deliveries</div>
        <ul className="mt-2 divide-y divide-white/10" data-deliveries>
          {(data?.deliveries.length ?? 0) === 0 && <li className="py-3 text-sm text-muted-foreground">Nothing sent yet.</li>}
          {data?.deliveries.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3" data-delivery={d.type} data-status={d.status}>
              <div className="min-w-0">
                <div className="truncate font-mono text-xs text-white">{d.type}</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {ago(d.createdAt)} · {d.attempts === 1 ? "1 attempt" : `${d.attempts} attempts`}
                  {d.lastStatus ? ` · HTTP ${d.lastStatus}` : ""}
                  {d.lastError && d.status !== "delivered" ? ` · ${d.lastError}` : ""}
                </div>
              </div>
              <Tag tone={STATUS[d.status].tone}>{STATUS[d.status].text}</Tag>
            </li>
          ))}
        </ul>
      </div>
      {!hook && !readOnly && (
        <Notice className="mt-5">
          Testing on your laptop? Use a tunnel or a request bin with an https URL; TaskFiber cannot reach localhost.
        </Notice>
      )}
    </Panel>
  );
}
