import dns, { type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/**
 * POSTs to a URL a user gave (a webhook) without letting it reach TaskFiber's own network: every address the host
 * resolves to must be public, checked inside the socket's DNS lookup, so a DNS answer that changes between a check and
 * the connection (rebinding) cannot slip through. IP literals are checked directly (Node does not call `lookup` for
 * them). Redirects are not followed. Each request has a hard deadline, so an endpoint that answers slowly, a byte at a
 * time, cannot hold a delivery open.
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
// Inside global unicast (2000::/3): the IETF protocol assignments (Teredo, ORCHID…) and the documentation ranges.
for (const [net6, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["3fff::", 20],
] as const)
  blocked.addSubnet(net6, bits, "ipv6");

/** The eight 16-bit groups of a valid IPv6 address (a trailing dotted IPv4 part included). */
function hextets(ip: string): number[] {
  let s = ip.toLowerCase().replace(/%.*$/, "");
  const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number) as [number, number, number, number];
    s = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split("::") as [string, string | undefined];
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = tail === undefined ? h : [...h, ...Array<string>(8 - h.length - t.length).fill("0"), ...t];
  return groups.map((g) => Number.parseInt(g, 16));
}

const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
const zero = (xs: number[]) => xs.every((x) => x === 0);

/**
 * True only for an address on the public internet: IPv4 outside the reserved ranges; IPv6 only in global unicast
 * (2000::/3). The IPv4 address inside the IPv4-in-IPv6 forms (compatible ::/96, mapped ::ffff:0:0/96, SIIT
 * ::ffff:0:0:0/96, NAT64 64:ff9b::/96, 6to4 2002::/16) is judged as IPv4.
 */
export function isPublicAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  if (family !== 6) return false;
  const h = hextets(ip);
  const [g6, g7] = [h[6]!, h[7]!];
  if (zero(h.slice(0, 6))) return !(g6 === 0 && g7 <= 1) && isPublicAddress(v4(g6, g7));
  if (zero(h.slice(0, 5)) && h[5] === 0xffff) return isPublicAddress(v4(g6, g7));
  if (zero(h.slice(0, 4)) && h[4] === 0xffff && h[5] === 0) return isPublicAddress(v4(g6, g7));
  if (h[0] === 0x64 && h[1] === 0xff9b) return zero(h.slice(2, 6)) && isPublicAddress(v4(g6, g7));
  if (h[0] === 0x2002) return isPublicAddress(v4(h[1]!, h[2]!));
  if ((h[0]! & 0xe000) !== 0x2000) return false;
  return !blocked.check(ip, "ipv6");
}

export interface SafePostOptions {
  /** Local tests only (WEBHOOKS_ALLOW_PRIVATE=1): http:// and private addresses. */
  allowPrivate: boolean;
  /** The whole request, from DNS to the status line, must finish within this. */
  timeoutMs: number;
}

/** Answers the status code; the response body is not read. The error never names the address a host resolved to. */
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
    if (net.isIP(literal) && !opts.allowPrivate && !isPublicAddress(literal)) return reject(new Error("refused: a private address"));

    const lookup = ((hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) => {
      dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error);
        const list = addresses as LookupAddress[];
        if (list.length === 0 || (!opts.allowPrivate && list.some((a) => !isPublicAddress(a.address)))) {
          return callback(new Error(`refused: ${hostname} resolves to a private address`));
        }
        if (options.all) callback(null, list);
        else callback(null, list[0]!.address, list[0]!.family);
      });
    }) as unknown as net.LookupFunction;

    const client = u.protocol === "https:" ? https : http;
    const req = client.request(u, { method: "POST", headers: { ...headers, "content-length": String(Buffer.byteLength(body)) }, lookup }, (res) => {
      clearTimeout(deadline);
      resolve({ status: res.statusCode ?? 0 });
      res.destroy();
    });
    const deadline = setTimeout(() => req.destroy(new Error(`timed out after ${opts.timeoutMs} ms`)), opts.timeoutMs);
    req.on("error", (e) => {
      clearTimeout(deadline);
      reject(e);
    });
    req.end(body);
  });
}
