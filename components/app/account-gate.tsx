"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAccount } from "~/components/app/account-provider";
import { Btn, Display, Eyebrow, Input, Notice, Spinner } from "~/components/app/kit";
import { errorText } from "~/lib/api";

/** Shows `children` once the visitor has an account; before that, the one-field start form (auth-light). */
export function AccountGate({ role, children }: { role: "worker" | "requester"; children: ReactNode }) {
  const { account, loading, start } = useAccount();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  if (loading)
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner />
      </div>
    );
  if (account) return <>{children}</>;
  const submit = async () => {
    setBusy(true);
    try {
      await start(name);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-xl py-16 tf-in">
      <Eyebrow>{role === "worker" ? "00 / Start working" : "00 / Start a project"}</Eyebrow>
      <Display className="mt-4 text-6xl md:text-7xl">{role === "worker" ? "GET PAID PER BATCH" : "PAY ONLY FOR CHECKED LABELS"}</Display>
      <p className="mt-6 max-w-md font-mono text-sm leading-relaxed text-muted-foreground">
        {role === "worker"
          ? "Pick a display name. Your money lands in a Fiber node that runs in this browser, with a key only you hold."
          : "Pick a display name. You fund a project once over Fiber; workers are paid per verified batch, and you see results only after they are paid."}
      </p>
      <form
        className="mt-10 flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" maxLength={40} className="sm:max-w-xs" />
        <Btn tone="primary" type="submit" disabled={busy || !name.trim()} chevron>
          {busy ? "Starting" : "Continue"}
        </Btn>
      </form>
      <Notice className="mt-8">
        Testnet demo: no email, no password. The account lives in a cookie in this browser. Your Fiber node's key is separate
        and protected by its own password.
      </Notice>
    </div>
  );
}
