"use client";

import { useEffect, useState } from "react";
import { useAccount } from "~/components/app/account-provider";
import { BtnLink, Display, Eyebrow, Notice, Spinner } from "~/components/app/kit";
import { KeysPanel } from "~/components/developers/keys-panel";
import { Reference } from "~/components/developers/reference";
import { WebhookPanel } from "~/components/developers/webhook-panel";

/** The API guide: a short intro, the account's keys, then the guide; the webhook lives in its section. */
export default function DevelopersPage() {
  const { account, loading, demo } = useAccount();
  // The examples name this site; the server render uses the hosted address until the page knows its own.
  const [origin, setOrigin] = useState("https://taskfiber.texlabs.org");
  useEffect(() => setOrigin(window.location.origin), []);

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="tf-in">
        <Eyebrow>API</Eyebrow>
        <Display className="mt-3 text-4xl md:text-5xl">API GUIDE</Display>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Everything the Request pages do, from your code: create a project, fund it from your Fiber node, get results by webhook, close it and get
          the rest back.
        </p>
      </div>

      {loading ? (
        <div className="flex min-h-24 items-center justify-center">
          <Spinner />
        </div>
      ) : account ? (
        <div className="space-y-3">
          {demo && <Notice tone="warn">Shared demo account: read-only here. Exit (top right) and start your own account to make keys.</Notice>}
          <KeysPanel readOnly={demo} origin={origin} />
        </div>
      ) : (
        <Notice title="Keys need an account">
          <span className="block">Start an account (one field, a display name), then come back to make a key.</span>
          <BtnLink href="/requester" tone="outline" size="sm" className="mt-3">
            Start an account
          </BtnLink>
        </Notice>
      )}

      <Reference origin={origin} webhook={account ? <WebhookPanel readOnly={demo} bare /> : undefined} />
    </div>
  );
}
