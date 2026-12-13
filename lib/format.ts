/** Display helpers. Amounts are shannons as bigint or decimal strings; 1 CKB = 10^8 shannons. */

const PER_CKB = 100_000_000n;

export function ckb(shannons: bigint | string | number | null | undefined, digits = 8): string {
  if (shannons === null || shannons === undefined) return "—";
  const v = typeof shannons === "bigint" ? shannons : BigInt(shannons);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / PER_CKB;
  let frac = (abs % PER_CKB).toString().padStart(8, "0").slice(0, digits).replace(/0+$/, "");
  if (digits === 0) frac = "";
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

export const ckbLabel = (shannons: bigint | string | number | null | undefined, digits = 4): string => `${ckb(shannons, digits)} CKB`;

/** "0x1234…cdef" */
export function short(hex: string | null | undefined, head = 6, tail = 4): string {
  if (!hex) return "—";
  const h = hex.startsWith("0x") ? hex : `0x${hex}`;
  return h.length <= head + tail + 3 ? h : `${h.slice(0, head + 2)}…${h.slice(-tail)}`;
}

export function ago(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return "—";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(ms).toISOString().slice(0, 10);
}

export const pct = (n: number | null | undefined): string => (n === null || n === undefined ? "—" : `${Math.round(n * 1000) / 10}%`);

/** "1 item", "2 items" (or the given plural). */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "12.5 RUSD", "100 CKB": an amount in base units (8 decimals for both) with its currency. */
export const amountLabel = (units: bigint | string | number | null | undefined, currency: string, digits = 4): string => `${ckb(units, digits)} ${currency}`;
