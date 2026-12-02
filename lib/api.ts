/** The browser's client for TaskFiber's own API (same origin). Amounts arrive as decimal strings of shannons. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: opts.body === undefined ? undefined : { "content-type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    // No JSON error from TaskFiber itself: a proxy or the tunnel answered (502, 504), or the route does not exist.
    const fallback =
      res.status >= 500
        ? `TaskFiber is not answering right now (HTTP ${res.status}). Try again in a minute.`
        : `TaskFiber could not handle this request (HTTP ${res.status}).`;
    throw new ApiError(res.status, err?.code ?? "http_error", err?.message ?? fallback);
  }
  return data as T;
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
