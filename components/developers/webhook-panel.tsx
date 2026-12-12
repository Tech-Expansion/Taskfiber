"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Block, Btn, CopyValue, Field, Input, Notice, StatusBadge, usePoll, type DotTone } from "~/components/app/kit";
import { api, errorText } from "~/lib/api";
import { ago } from "~/lib/format";

/** The secret comes in full only from saving a new webhook or making a new secret; after that, its last 4 characters. */
interface Webhook {
  url: string;
  secretHint: string;
  createdAt: number;
  /** The events it gets: the ones picked, or the default set (everything about the account's own projects and payments). */
  events: string[];
  eventsPicked: boolean;
}

const WORK = "work.available";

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
export function WebhookPanel({ readOnly, bare = false }: { readOnly: boolean; bare?: boolean }) {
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
  // work.available is the one event not in the default set: switching it off goes back to the default when nothing else
  // was picked.
  const wantsWork = hook?.events.includes(WORK) ?? false;
  const toggleWork = (on: boolean) => {
    if (!hook) return;
    const rest = hook.events.filter((e) => e !== WORK);
    const events = on ? [...rest, WORK] : hook.eventsPicked && rest.length > 0 ? rest : null;
    void act(() => api("/api/me/webhook", { method: "PUT", body: { url: hook.url, events } }), on ? "New work will be sent to your endpoint" : "work.available turned off");
  };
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
    <Block bare={bare} className={bare ? "min-w-0 border-t-0 pt-0" : "min-w-0"} label="Your webhook" right={hook ? <StatusBadge tone="ok">On</StatusBadge> : <StatusBadge tone="idle">Off</StatusBadge>}>
      {error && (
        <Notice tone="error" className="mb-4">
          Could not load the webhook: {error}. Trying again every 5 seconds.
        </Notice>
      )}
      {!readOnly && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Endpoint URL" hint="https only. Only events from the moment you save it are sent. Testing locally? Use a tunnel: TaskFiber cannot reach localhost.">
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
            <div className="font-sans font-semibold text-[11px] uppercase tracking-wider text-white">Events</div>
            <p className="mt-2 text-sm text-muted-foreground">
              {hook.eventsPicked ? `Only: ${hook.events.join(", ")}.` : "Everything about your own projects and payouts."}
            </p>
            {!readOnly && (
              <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                <input type="checkbox" checked={wantsWork} disabled={busy} onChange={(e) => toggleWork(e.target.checked)} className="mt-1 size-5 shrink-0 accent-red-400" data-work-events />
                <span>
                  Also send <span className="font-mono text-xs text-white">{WORK}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">New work on other people&apos;s projects: for workers and AI agents.</span>
                </span>
              </label>
            )}
          </div>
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
              <StatusBadge tone={STATUS[d.status].tone}>{STATUS[d.status].text}</StatusBadge>
            </li>
          ))}
        </ul>
      </div>
    </Block>
  );
}
