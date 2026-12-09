"use client";

import { useEffect, useState } from "react";
import { useAccount } from "~/components/app/account-provider";
import { BtnLink, Notice, Spinner } from "~/components/app/kit";
import { ApiReference } from "~/components/developers/api-reference";
import { KeysPanel } from "~/components/developers/keys-panel";
import { WebhookPanel } from "~/components/developers/webhook-panel";

/**
 * The API page: the reference, laid out like the big API references (sidebar, endpoints with their parameters, code and
 * responses beside them), with the account's keys under Authentication and its webhook under Webhooks.
 */
export default function DevelopersPage() {
  const { account, loading, demo } = useAccount();
  // The examples name this site; the server render uses the hosted address until the page knows its own.
  const [origin, setOrigin] = useState("https://taskfiber.texlabs.org");
  useEffect(() => setOrigin(window.location.origin), []);

  const keys = loading ? (
    <div className="flex min-h-16 items-center">
      <Spinner />
    </div>
  ) : account ? (
    <div className="space-y-3">
      {demo && <Notice tone="warn">Shared demo account: read-only. Exit (top right) and start your own account to make keys.</Notice>}
      <KeysPanel readOnly={demo} origin={origin} />
    </div>
  ) : (
    <Notice title="Keys need an account">
      <span className="block">Start an account (one field, a display name), then come back to create a key.</span>
      <BtnLink href="/requester" tone="outline" size="sm" className="mt-3">
        Start an account
      </BtnLink>
    </Notice>
  );

  return <ApiReference origin={origin} keys={keys} webhook={account ? <WebhookPanel readOnly={demo} bare /> : undefined} />;
}
