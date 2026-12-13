import { createHmac } from "node:crypto";
import net from "node:net";
import { describe, expect, it } from "vitest";
import { isPublicAddress, safePost } from "~/server/net/safe-post";
import { createAccount } from "~/server/services/accounts";
import {
  RETRY_AFTER_MS,
  collectWebhookEvents,
  deleteWebhook,
  deliverWebhooks,
  queueTestEvent,
  recentDeliveries,
  setWebhook,
  signature,
  rotateSecret,
  webhookOf,
  webhookView,
  type PostFn,
} from "~/server/services/webhooks";
import { logEvent } from "~/server/util";
import { requesterWithProject, world, type TestWorld } from "./helpers";

const ok: PostFn = async () => ({ status: 200 });

function withWebhook(w: TestWorld) {
  const { requester: account, project } = requesterWithProject(w);
  const made = setWebhook(w.ctx, account.id, "https://hooks.example.com/taskfiber");
  return { account, project, hook: { ...made, secret: made.secret! } }; // a new webhook always answers its secret
}

const types = (w: TestWorld, accountId: string) => recentDeliveries(w.ctx, accountId).map((d) => d.type).reverse();

describe("webhook signature", () => {
  it("is t=<seconds>,v1=<HMAC-SHA256 of '<t>.<body>'>", () => {
    const body = '{"id":"whd_1"}';
    const want = createHmac("sha256", "whsec_test").update(`1800000000.${body}`).digest("hex");
    expect(signature("whsec_test", 1_800_000_000, body)).toBe(`t=1800000000,v1=${want}`);
  });
});

describe("webhook addresses", () => {
  it("refuses private, loopback, link-local, CGNAT, multicast and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fc00::1", "fd12::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "ff02::1"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["8.8.8.8", "104.21.94.14", "172.32.0.1", "100.128.0.1", "2606:4700:3033::6815:5e0e", "::ffff:8.8.8.8"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("decodes IPv4 inside IPv6 (compatible, SIIT, NAT64, 6to4) and takes only global unicast IPv6", () => {
    for (const ip of ["::7f00:1", "::127.0.0.1", "::ffff:0:7f00:1", "64:ff9b::a9fe:a9fe", "64:ff9b::10.0.0.1", "2002:7f00:1::", "2002:a00:1::1", "fec0::1", "100::1", "2001::1", "2001:db8::1", "3fff::1", "::ffff:7f00:1"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["64:ff9b::808:808", "2002:808:808::1", "2a00:1450:4001:80b::200e"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("never connects to a host that resolves to a private address, and does not say which", async () => {
    const attempt = safePost("https://localhost:9/hook", "{}", {}, { allowPrivate: false, timeoutMs: 2_000 });
    await expect(attempt).rejects.toThrow(/private address/);
    await expect(attempt).rejects.not.toThrow(/127\.0\.0\.1|::1/);
  });

  it("gives up on an endpoint that drips its answer, at the deadline", async () => {
    // Sends a status line, then a header byte every 100 ms, forever: no idle timeout ever fires.
    const timers: NodeJS.Timeout[] = [];
    const server = net.createServer((socket) => {
      socket.on("error", () => undefined);
      socket.write("HTTP/1.1 200 OK\r\n");
      timers.push(setInterval(() => socket.write("x"), 100));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as net.AddressInfo).port;
    const started = Date.now();
    try {
      await expect(safePost(`http://127.0.0.1:${port}/`, "{}", {}, { allowPrivate: true, timeoutMs: 400 })).rejects.toThrow(/timed out/);
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      timers.forEach(clearInterval);
      server.close();
    }
  }, 10_000);

  it("takes https only, unless private addresses are allowed for local tests", () => {
    const w = world();
    const { account } = createAccount(w.ctx, "Lab");
    expect(() => setWebhook(w.ctx, account.id, "http://hooks.example.com/x")).toThrow(/https/);
    expect(() => setWebhook(w.ctx, account.id, "https://user:pw@hooks.example.com/x")).toThrow(/user name or password/);
    expect(() => setWebhook(w.ctx, account.id, "not a url")).toThrow(/full https/);
    for (const url of ["https://127.0.0.1/hook", "https://10.0.0.5/hook", "https://[::1]/hook", "https://169.254.169.254/latest", "https://localhost/hook", "https://api.localhost/hook"]) {
      expect(() => setWebhook(w.ctx, account.id, url), url).toThrow(/private network/);
    }
    w.ctx.env = { ...w.ctx.env, webhooksAllowPrivate: true };
    expect(setWebhook(w.ctx, account.id, "http://127.0.0.1:4100/hook").url).toBe("http://127.0.0.1:4100/hook");
  });
});

describe("webhook secret", () => {
  it("is shown when the webhook is made and when it is rotated, not when it is read", () => {
    const w = world();
    const { account, hook } = withWebhook(w);
    expect(hook.secret).toMatch(/^whsec_/);
    const view = webhookView(w.ctx, account.id)!;
    expect(JSON.stringify(view)).not.toContain(hook.secret);
    expect(view).toMatchObject({ url: "https://hooks.example.com/taskfiber", secretHint: hook.secret.slice(-4) });
    expect(setWebhook(w.ctx, account.id, "https://hooks.example.com/moved").secret).toBeUndefined();
    const rotated = rotateSecret(w.ctx, account.id);
    expect(rotated.secret).toMatch(/^whsec_/);
    expect(rotated.secret).not.toBe(hook.secret);
  });
});

describe("webhook events", () => {
  it("turns the requester's project events into deliveries, one results.released per run", () => {
    const w = world();
    const { account, project, hook } = withWebhook(w);
    expect(hook.secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    const other = requesterWithProject(w); // no webhook
    const e = (kind: string, projectId = project.id, ref = "r", data: Record<string, unknown> = {}) => logEvent(w.ctx, "info", kind, { projectId, ref, data });
    e("funding.paid", project.id, "fnd_1", { amount: 5n, paymentHash: "0xabc" });
    e("payout.paid", project.id, "trf_1");
    e("payout.paid", project.id, "trf_2");
    e("item.needs_review", project.id, "itm_9");
    e("batch.passed");
    e("refund.created", project.id, "trf_3", { amount: 7n });
    e("refund.paid", project.id, "trf_3", { amount: 7n, paymentHash: "0xdef" });
    e("project.closed");
    e("funding.paid", other.project.id);
    collectWebhookEvents(w.ctx);
    expect(types(w, account.id)).toEqual(["project.funded", "item.needs_review", "refund.invoice_requested", "refund.paid", "project.closed", "results.released"]);
    const funded = recentDeliveries(w.ctx, account.id).find((d) => d.type === "project.funded")!;
    expect(JSON.parse(funded.payload)).toMatchObject({ type: "project.funded", projectId: project.id, data: { amount: "5", paymentHash: "0xabc" } });
    const refund = recentDeliveries(w.ctx, account.id).find((d) => d.type === "refund.invoice_requested")!;
    expect(JSON.parse(refund.payload).data).toEqual({ transferId: "trf_3", amount: "7", currency: "CKB" });
    expect(recentDeliveries(w.ctx, other.requester.id)).toEqual([]);
  });

  it("sends results.released when a closing project delivers the items still waiting for a worker", () => {
    const w = world();
    const { account, project } = withWebhook(w);
    logEvent(w.ctx, "info", "items.settled", { projectId: project.id, data: { settled: 3 } });
    collectWebhookEvents(w.ctx);
    expect(types(w, account.id)).toEqual(["results.released"]);
  });

  it("sends nothing from before the webhook was set, and nothing twice", () => {
    const w = world();
    const { requester: account, project } = requesterWithProject(w);
    logEvent(w.ctx, "info", "funding.paid", { projectId: project.id, ref: "old" });
    setWebhook(w.ctx, account.id, "https://hooks.example.com/x");
    collectWebhookEvents(w.ctx);
    expect(types(w, account.id)).toEqual([]);
    logEvent(w.ctx, "info", "project.closed", { projectId: project.id });
    collectWebhookEvents(w.ctx);
    collectWebhookEvents(w.ctx);
    expect(types(w, account.id)).toEqual(["project.closed"]);
  });
});

describe("webhook delivery", () => {
  it("posts the signed body and marks it delivered", async () => {
    const w = world();
    const { account, hook } = withWebhook(w);
    queueTestEvent(w.ctx, account.id);
    const seen: { url: string; body: string; headers: Record<string, string> }[] = [];
    await deliverWebhooks(w.ctx, async (url, body, headers) => {
      seen.push({ url, body, headers });
      return { status: 204 };
    });
    expect(seen).toHaveLength(1);
    const { url, body, headers } = seen[0]!;
    expect(url).toBe("https://hooks.example.com/taskfiber");
    expect(headers["TaskFiber-Event"]).toBe("webhook.test");
    expect(headers["TaskFiber-Signature"]).toBe(signature(hook.secret, Math.floor(w.ctx.now() / 1000), body));
    expect(JSON.parse(body)).toMatchObject({ id: headers["TaskFiber-Delivery"], type: "webhook.test" });
    expect(recentDeliveries(w.ctx, account.id)[0]).toMatchObject({ status: "delivered", attempts: 1, lastStatus: 204 });
  });

  it("retries after 30 s, 2 min, 10 min, 1 h and 6 h, then gives up", async () => {
    const w = world();
    const { account } = withWebhook(w);
    queueTestEvent(w.ctx, account.id);
    let calls = 0;
    const failing: PostFn = async () => {
      calls++;
      return { status: 500 };
    };
    await deliverWebhooks(w.ctx, failing);
    for (const wait of RETRY_AFTER_MS) {
      w.advance(wait - 1);
      await deliverWebhooks(w.ctx, failing);
      w.advance(1);
      await deliverWebhooks(w.ctx, failing);
    }
    expect(RETRY_AFTER_MS).toEqual([30_000, 120_000, 600_000, 3_600_000, 21_600_000]);
    expect(calls).toBe(6);
    expect(recentDeliveries(w.ctx, account.id)[0]).toMatchObject({ status: "failed", attempts: 6, lastStatus: 500 });
  });

  it("fails a pending delivery whose webhook was removed, without posting", async () => {
    const w = world();
    const { account } = withWebhook(w);
    queueTestEvent(w.ctx, account.id);
    deleteWebhook(w.ctx, account.id);
    let posted = false;
    await deliverWebhooks(w.ctx, async () => {
      posted = true;
      return { status: 200 };
    });
    expect(posted).toBe(false);
    expect(webhookOf(w.ctx, account.id)).toBeNull();
    expect(recentDeliveries(w.ctx, account.id)[0]).toMatchObject({ status: "failed", lastError: "webhook removed" });
    await deliverWebhooks(w.ctx, ok);
  });

  it("keeps one test event at a time per account", async () => {
    const w = world();
    const { account } = withWebhook(w);
    queueTestEvent(w.ctx, account.id);
    expect(() => queueTestEvent(w.ctx, account.id)).toThrow(/already on its way/);
    await deliverWebhooks(w.ctx, ok);
    expect(() => queueTestEvent(w.ctx, account.id)).not.toThrow();
  });

  it("replaces a test event that failed and waits to retry, so a fixed endpoint can be tested at once", async () => {
    const w = world();
    const { account } = withWebhook(w);
    queueTestEvent(w.ctx, account.id);
    await deliverWebhooks(w.ctx, async () => ({ status: 500 }));
    expect(() => queueTestEvent(w.ctx, account.id)).not.toThrow();
    const [fresh, old] = recentDeliveries(w.ctx, account.id);
    expect(fresh).toMatchObject({ type: "webhook.test", status: "pending", attempts: 0 });
    expect(old).toMatchObject({ type: "webhook.test", status: "failed", lastError: "replaced by a new test event" });
  });

  it("serves every account in a pass, however long one account's queue is", async () => {
    const w = world();
    const busy = withWebhook(w);
    for (let i = 0; i < 12; i++) logEvent(w.ctx, "info", "item.needs_review", { projectId: busy.project.id, ref: `itm_${i}` });
    collectWebhookEvents(w.ctx);
    w.advance(1_000);
    const quiet = withWebhook(w);
    queueTestEvent(w.ctx, quiet.account.id);
    const urls: string[] = [];
    const seen: string[] = [];
    await deliverWebhooks(w.ctx, async (url, _body, headers) => {
      urls.push(url);
      seen.push(headers["TaskFiber-Event"]!);
      return { status: 200 };
    });
    expect(seen).toContain("webhook.test");
    expect(seen.filter((t) => t === "item.needs_review").length).toBeLessThanOrEqual(2);
  });

  it("does not bring a removed webhook's delivery back when its attempt ends later", async () => {
    const w = world();
    const { account } = withWebhook(w);
    queueTestEvent(w.ctx, account.id);
    await deliverWebhooks(w.ctx, async () => {
      // While the attempt is in flight, the owner removes the webhook and sets a new one.
      deleteWebhook(w.ctx, account.id);
      setWebhook(w.ctx, account.id, "https://hooks.example.com/new");
      return { status: 500 };
    });
    expect(recentDeliveries(w.ctx, account.id)[0]).toMatchObject({ status: "failed", lastError: "webhook removed" });
  });

  it("sends nothing queued for a removed webhook to the URL set after it", async () => {
    const w = world();
    const { account } = withWebhook(w);
    queueTestEvent(w.ctx, account.id);
    deleteWebhook(w.ctx, account.id);
    setWebhook(w.ctx, account.id, "https://hooks.example.com/new");
    const urls: string[] = [];
    await deliverWebhooks(w.ctx, async (url) => {
      urls.push(url);
      return { status: 200 };
    });
    expect(urls).toEqual([]);
  });
});
