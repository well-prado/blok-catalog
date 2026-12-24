// The zendesk nodes' one call to Zendesk: the credential from the step's `zendesk` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { subdomain?: string; email?: string; apiToken?: string; oauthToken?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { zendesk?: Conn } };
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
  const conn = ctx.connections?.zendesk;
  if (!conn?.subdomain) throw new Error("the zendesk connection has no subdomain field");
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

const pairs = (o: Record<string, unknown> = {}) =>
  new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v === undefined || v === null ? [] : [[k, String(v)]])));

const parse = (bytes: Uint8Array): any => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // not JSON: a file, an empty answer, or a proxy's HTML page
  }
};

const authorization = (conn: Conn) => {
  if (conn.oauthToken) return `Bearer ${conn.oauthToken}`;
  if (!conn.email || !conn.apiToken) throw new Error("the zendesk connection needs email and apiToken, or oauthToken");
  return `Basic ${Buffer.from(`${conn.email}/token:${conn.apiToken}`).toString("base64")}`;
};

// Zendesk says why, field by field, in details.
const reasons = (data: any): string[] =>
  Object.entries(data?.details ?? {}).flatMap(([field, list]) => (Array.isArray(list) ? list.map((d: any) => `${field}: ${d?.description ?? "invalid"}`) : []));

// Never a path built from something that is not a ticket's number.
export const ticketPath = (id: number) => {
  if (!Number.isInteger(id) || id < 1) throw fail("invalid_input", "ticketId must be a positive number");
  return `/api/v2/tickets/${id}`;
};

export const ticketOf = (ctx: Ctx, t: any) => ({
  ticketId: t.id, subject: t.subject ?? "", description: t.description ?? "", status: t.status, priority: t.priority ?? null, type: t.type ?? null, requesterId: t.requester_id,
  assigneeId: t.assignee_id ?? null, groupId: t.group_id ?? null, tags: t.tags ?? [], createdAt: t.created_at, updatedAt: t.updated_at,
  url: `https://${connection(ctx).subdomain}.zendesk.com/agent/tickets/${t.id}`,
});

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? `https://${conn.subdomain}.zendesk.com`).replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: authorization(conn), accept: "application/json" };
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
      throw fail("upstream_unavailable", `Zendesk did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = res.ok ? null : refusedCode(res.status);
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String(([data?.description ?? data?.error?.title ?? data?.error, ...reasons(data)].filter(Boolean).join(": ") || undefined) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.subdomain]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
