"use client";

import { useEffect, useState } from "react";
import { useAccount } from "~/components/app/account-provider";
import { BtnLink, Display, Eyebrow, Notice, Spinner } from "~/components/app/kit";
import { KeysPanel } from "~/components/developers/keys-panel";
import { Reference } from "~/components/developers/reference";
import { WebhookPanel } from "~/components/developers/webhook-panel";

/** The requester API: keys and the webhook for a signed-in requester, and the reference for everyone. */
export default function DevelopersPage() {
  const { account, loading, demo } = useAccount();
  // The examples name this site; the server render uses the hosted address until the page knows its own.
  const [origin, setOrigin] = useState("https://taskfiber.texlabs.org");
  useEffect(() => setOrigin(window.location.origin), []);

  return (
    <div className="space-y-16">
      <div className="max-w-3xl tf-in">
        <Eyebrow>Developers</Eyebrow>
        <Display className="mt-3 text-4xl md:text-6xl">THE REQUESTER API</Display>
        <p className="mt-5 text-sm leading-relaxed text-muted-foreground md:text-base">
          Everything the requester pages do, from your own code: create a project, fund it from your own Fiber node, hear about results by
          webhook, download them, then close it and get the rest back. Use it to send your model&apos;s outputs for checking and take the
          checked labels back into your pipeline.
        </p>
      </div>

      {loading ? (
        <div className="flex min-h-32 items-center justify-center">
          <Spinner />
        </div>
      ) : account ? (
        <div className="space-y-4">
          {demo && (
            <Notice tone="warn" title="Shared demo requester">
              Every visitor shares this account, so it is read-only here. Exit (top right) and start your own account to make keys.
            </Notice>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <KeysPanel readOnly={demo} />
            <WebhookPanel readOnly={demo} />
          </div>
        </div>
      ) : (
        <Notice title="Keys need an account">
          <span className="block">Start a requester account (one field, a display name), then come back here to make a key.</span>
          <BtnLink href="/requester" tone="outline" size="sm" className="mt-3">
            Start an account
          </BtnLink>
        </Notice>
      )}

      <Reference origin={origin} />
    </div>
  );
}
