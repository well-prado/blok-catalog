// The chatwoot nodes' one call to Chatwoot: the credential from the step's `chatwoot` connection, a timeout, and
// its refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { url?: string; accessToken?: string; accountId?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { chatwoot?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 30_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.chatwoot;
  if (!conn?.url) throw new Error("the chatwoot connection has no url field");
  if (!conn?.accessToken) throw new Error("the chatwoot connection has no accessToken field");
  if (!conn?.accountId) throw new Error("the chatwoot connection has no accountId field");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "provider_rejected"
  : status === 403 ? "forbidden"
  : status === 404 || status === 410 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 || status === 408 ? "upstream_unavailable"
  : "provider_rejected";

// A list goes as the same name again and again.
const pairs = (o: Record<string, unknown> = {}) =>
  new URLSearchParams(Object.entries(o).flatMap(([k, v]) => ([v].flat().filter((x) => x !== undefined && x !== null).map((x) => [k, String(x)]))));

const parse = (bytes: Uint8Array): any => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // not JSON: a file, an empty answer, or a proxy's HTML page
  }
};

const time = (x: unknown) => (typeof x === "number" ? new Date(x * 1000).toISOString() : typeof x === "string" ? new Date(x).toISOString() : null);

export const contactOf = (c: any) => ({
  id: c.id, name: c.name ?? null, email: c.email ?? null, phone: c.phone_number ?? null, identifier: c.identifier ?? null, customAttributes: c.custom_attributes ?? {}, createdAt: time(c.created_at) ?? "",
});
export const contactBody = (x: { name?: string; email?: string; phone?: string; identifier?: string; customAttributes?: Record<string, unknown> }) => ({
  name: x.name, email: x.email, phone_number: x.phone, identifier: x.identifier, custom_attributes: x.customAttributes,
});
export const conversationOf = (c: any) => ({
  id: c.id, status: c.status, inboxId: c.inbox_id, contactId: c.meta?.sender?.id ?? null, contactName: c.meta?.sender?.name ?? null, assigneeId: c.meta?.assignee?.id ?? null,
  labels: c.labels ?? [], unread: c.unread_count ?? 0, updatedAt: time(c.last_activity_at ?? c.timestamp),
});
const KINDS = ["incoming", "outgoing", "activity", "template"] as const;
export const messageOf = (m: any) => ({
  id: m.id, kind: KINDS[m.message_type as number] ?? "activity", text: m.content ?? "", private: m.private === true, senderName: m.sender?.name ?? null,
  files: (m.attachments ?? []).map((x: any) => x.data_url as string).filter(Boolean), at: time(m.created_at) ?? "",
});

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (`${conn.url!.replace(/\/+$/, "")}/api/v1/accounts/${encodeURIComponent(conn.accountId!)}`).replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { api_access_token: conn.accessToken!, accept: "application/json" };
  let body = send.body;
  if (send.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(send.json);
  } else if (send.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = pairs(send.form).toString();
  }
  const maybe = send.write ? "; the write may have happened" : "";
  for (let tries = 1; ; tries++) {
    let res: Response;
    let bytes: Uint8Array;
    try {
      res = await fetch(`${base}${path}${query ? `?${query}` : ""}`, {
        method,
        headers: { ...headers, ...send.headers },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e: any) {
      // Never the error's own message: it can carry the URL.
      throw fail("upstream_unavailable", `Chatwoot did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = (res.status === 422 && /already been taken/i.test(data?.message ?? "") ? "conflict" : null) ?? (res.ok ? null : refusedCode(res.status));
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String((data?.message ?? (Array.isArray(data?.errors) ? data.errors.join("; ") : data?.error)) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.accessToken, conn.webhookSecret]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
