import dns, { type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/**
 * POSTs to a URL a user gave (a webhook) without letting it reach TaskFiber's own network: every address the host
 * resolves to must be public, checked inside the socket's DNS lookup, so a DNS answer that changes between a check and
 * the connection (rebinding) cannot slip through. IP literals are checked directly (Node does not call `lookup` for
 * them). Redirects are not followed.
 */

const blocked = new net.BlockList();
for (const [net4, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(net4, bits, "ipv4");
for (const [net6, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
] as const)
  blocked.addSubnet(net6, bits, "ipv6");

/** An IPv4 address inside an IPv4-mapped IPv6 address (::ffff:a.b.c.d or ::ffff:hhhh:hhhh), else null. */
function mappedV4(ip: string): string | null {
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (dotted) return dotted[1]!;
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (!hex) return null;
  const hi = Number.parseInt(hex[1]!, 16);
  const lo = Number.parseInt(hex[2]!, 16);
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

export function isPublicAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  if (family === 6) {
    const v4 = mappedV4(ip);
    return v4 ? isPublicAddress(v4) : !blocked.check(ip, "ipv6");
  }
  return false;
}

export interface SafePostOptions {
  /** Local tests only (WEBHOOKS_ALLOW_PRIVATE=1): http:// and private addresses. */
  allowPrivate: boolean;
  timeoutMs: number;
}

export function safePost(url: string, body: string, headers: Record<string, string>, opts: SafePostOptions): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return reject(new Error("not a URL"));
    }
    if (u.protocol !== "https:" && !(opts.allowPrivate && u.protocol === "http:")) return reject(new Error("only https:// webhooks"));
    const literal = u.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(literal) && !opts.allowPrivate && !isPublicAddress(literal)) return reject(new Error(`refused: ${literal} is a private address`));

    const lookup = ((hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) => {
      dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error);
        const list = addresses as LookupAddress[];
        const bad = opts.allowPrivate ? undefined : list.find((a) => !isPublicAddress(a.address));
        if (bad || list.length === 0) return callback(new Error(`refused: ${hostname} resolves to a private address (${bad?.address ?? "none"})`));
        if (options.all) callback(null, list);
        else callback(null, list[0]!.address, list[0]!.family);
      });
    }) as unknown as net.LookupFunction;

    const client = u.protocol === "https:" ? https : http;
    const req = client.request(
      u,
      { method: "POST", headers: { ...headers, "content-length": String(Buffer.byteLength(body)) }, lookup, timeout: opts.timeoutMs },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0 });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timed out after ${opts.timeoutMs} ms`)));
    req.on("error", reject);
    req.end(body);
  });
}
