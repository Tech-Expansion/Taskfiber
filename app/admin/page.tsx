"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Btn, CopyValue, Display, Dot, Eyebrow, Input, Panel, Stat, usePoll } from "~/components/app/kit";
import { api, ApiError, errorText } from "~/lib/api";
import { ago, ckb, pct, short } from "~/lib/format";
import { Amount, CkbAmount } from "~/components/app/ckb-mark";

interface Overview {
  projects: { id: string; title: string; status: string; taskType: string; currency?: "CKB" | "RUSD"; requester: string; available: string; funded: string; spent: string; items: number; final: number; needsReview: number }[];
  workers: { accountId: string; name: string; projectId: string; project: string; status: string; accuracy: number | null; tier: string | null; batches: number; flagged: number }[];
  transfers: { id: string; kind: string; account: string; project: string; amount: string; currency?: "CKB" | "RUSD"; status: string; attempts: number; lastError: string | null; paymentHash: string | null; createdAt: number; paidAt: number | null }[];
  review: { itemId: string; projectId: string; project: string; seq: number }[];
  grants: { id: string; account: string; amount: string; status: string; txHash: string | null; error: string | null }[];
  events: { id: number; at: number; level: string; kind: string; projectId: string | null; accountId: string | null; ref: string | null; data: string | null }[];
  node: {
    info: { nodeId: string; network: string; version: string } | null;
    channels: { channelId: string; peer: string; status: string; currency?: "CKB" | "RUSD" | null; localBalance: string; remoteBalance: string; awaitingAccept: boolean }[];
    liquidity: { platformCanSend: string; nodeCanSend: string };
    rusdLiquidity?: { platformCanSend: string; nodeCanSend: string };
  };
  grantWallet: { address: string; balance: string } | null;
}

export default function AdminPage() {
  const [authed, setAuthed] = useState(true);
  const { data, error, reload } = usePoll(
    () =>
      api<Overview>("/api/admin/overview").catch((e) => {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setAuthed(false);
        throw e;
      }),
    4_000,
  );
  return (
    <div className="relative min-h-screen">
      <div className="relative z-10 mx-auto max-w-7xl px-4 pb-8 pt-8 md:px-8">
        <Eyebrow>Operator view</Eyebrow>
        {!authed && !data ? <Login onDone={() => { setAuthed(true); reload(); }} /> : data ? <Overview data={data} /> : <p className="mt-16 text-xs text-muted-foreground">{error ?? "Loading…"}</p>}
      </div>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState("");
  return (
    <form
      className="mx-auto mt-24 max-w-md space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        api("/api/admin/session", { body: { token } }).then(onDone, (err) => toast.error(errorText(err)));
      }}
    >
      <Display className="text-4xl">OPERATOR</Display>
      <Input type="password" placeholder="ADMIN_TOKEN" value={token} onChange={(e) => setToken(e.target.value)} />
      <Btn tone="primary" type="submit" chevron>
        Enter
      </Btn>
    </form>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full font-mono text-[11px]">
        <thead className="sticky top-0 bg-card text-left text-muted-foreground">
          <tr>{head.map((h) => <th key={h} className="font-sans font-semibold whitespace-nowrap px-2 py-2 font-normal uppercase tracking-wider text-[10px]">{h}</th>)}</tr>
        </thead>
        <tbody className="[&_td]:whitespace-nowrap [&_td]:px-2 [&_td]:py-1.5 [&_tr]:border-t [&_tr]:border-white/10">{children}</tbody>
      </table>
    </div>
  );
}

function Overview({ data }: { data: Overview }) {
  const failed = data.transfers.filter((t) => t.status !== "paid" && t.lastError);
  return (
    <div className="mt-8 space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Panel label="Platform node">
          <Stat label={data.node.info ? `fnn ${data.node.info.version} · ${data.node.info.network}` : "unreachable"} value={data.node.channels.length} sub="channels" />
          {data.node.info && <CopyValue className="mt-3" value={data.node.info.nodeId} display={short(data.node.info.nodeId, 8, 6)} />}
        </Panel>
        <Panel label="Can pay out now">
          <Stat
            label="Across ready channels"
            value={<CkbAmount value={ckb(data.node.liquidity.platformCanSend, 0)} />}
            sub={data.node.rusdLiquidity ? <Amount value={ckb(data.node.rusdLiquidity.platformCanSend, 2)} currency="RUSD" /> : "Reserve excluded"}
          />
        </Panel>
        <Panel label="Grant wallet">
          <Stat label="Testnet balance" value={data.grantWallet ? <CkbAmount value={ckb(data.grantWallet.balance, 0)} /> : "—"} sub={data.grantWallet ? short(data.grantWallet.address, 10, 6) : "not configured"} />
        </Panel>
        <Panel label="Attention">
          <Stat label="Failed / retrying payments" value={failed.length} sub={`${data.review.length} items need review`} />
        </Panel>
      </div>

      <Panel label="Projects">
        <Table head={["project", "requester", "type", "status", "items", "final", "review", "funded", "spent", "available"]}>
          {data.projects.map((p) => (
            <tr key={p.id}>
              <td className="max-w-56 truncate">{p.title}</td>
              <td>{p.requester}</td>
              <td>{p.taskType}</td>
              <td>{p.status}</td>
              <td>{p.items}</td>
              <td>{p.final}</td>
              <td>{p.needsReview}</td>
              <td className="tabular">
                {ckb(p.funded, 2)} {p.currency === "RUSD" ? "RUSD" : ""}
              </td>
              <td className="tabular">{ckb(p.spent, 2)}</td>
              <td className="tabular">{ckb(p.available, 2)}</td>
            </tr>
          ))}
        </Table>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel label="Workers · blocked first">
          <Table head={["worker", "project", "status", "accuracy", "tier", "batches", "flagged"]}>
            {data.workers.map((w) => (
              <tr key={`${w.accountId}-${w.projectId}`}>
                <td>{w.name}</td>
                <td className="max-w-40 truncate">{w.project}</td>
                <td>
                  <span className="inline-flex items-center gap-2">
                    <Dot tone={w.status === "blocked" ? "bad" : w.status === "active" ? "ok" : "idle"} />
                    {w.status}
                  </span>
                </td>
                <td className="tabular">{pct(w.accuracy)}</td>
                <td>{w.tier ?? "—"}</td>
                <td>{w.batches}</td>
                <td className={w.flagged ? "text-amber-400" : ""}>{w.flagged}</td>
              </tr>
            ))}
          </Table>
        </Panel>
        <Panel label="Payments · unpaid and failing first">
          <Table head={["kind", "to", "amount", "status", "tries", "hash / error"]}>
            {data.transfers.map((t) => (
              <tr key={t.id}>
                <td>{t.kind}</td>
                <td>{t.account}</td>
                <td className="tabular">
                  {ckb(t.amount, 4)} {t.currency === "RUSD" ? "RUSD" : ""}
                </td>
                <td>
                  <span className="inline-flex items-center gap-2">
                    <Dot tone={t.status === "paid" ? "ok" : t.lastError ? "warn" : "busy"} />
                    {t.status}
                  </span>
                </td>
                <td>{t.attempts}</td>
                <td className="max-w-64 truncate">{t.status === "paid" ? short(t.paymentHash, 8, 6) : (t.lastError ?? "—")}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel label="Platform channels">
          <Table head={["peer", "status", "platform side", "peer side"]}>
            {data.node.channels.map((c) => (
              <tr key={c.channelId}>
                <td>{short(c.peer, 8, 6)}</td>
                <td>
                  {c.awaitingAccept ? "awaiting accept" : c.status}
                  {c.currency === "RUSD" ? " · RUSD" : ""}
                </td>
                <td className="tabular">{ckb(c.localBalance, 2)}</td>
                <td className="tabular">{ckb(c.remoteBalance, 2)}</td>
              </tr>
            ))}
          </Table>
        </Panel>
        <Panel label="Grants">
          <Table head={["to", "amount", "status", "tx / error"]}>
            {data.grants.map((g) => (
              <tr key={g.id}>
                <td>{g.account}</td>
                <td className="tabular">{ckb(g.amount, 0)}</td>
                <td>{g.status}</td>
                <td className="max-w-64 truncate">{g.error ?? short(g.txHash, 8, 6)}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      </div>

      <Panel label="Event log">
        <Table head={["when", "level", "event", "ref", "data"]}>
          {data.events.map((e) => (
            <tr key={e.id}>
              <td>{ago(e.at)}</td>
              <td className={e.level === "error" ? "text-destructive" : e.level === "warn" ? "text-amber-400" : ""}>{e.level}</td>
              <td>{e.kind}</td>
              <td>{e.ref ?? ""}</td>
              <td className="max-w-[420px] truncate text-muted-foreground">{e.data}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}
