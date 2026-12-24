// The linear nodes' one call to Linear: the credential from the step's `linear` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { apiKey?: string; accessToken?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { linear?: Conn } };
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
  const conn = ctx.connections?.linear;

  if (!conn?.apiKey && !conn?.accessToken) throw new Error("the linear connection needs apiKey or accessToken");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "quota_exceeded"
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

// GraphQL refusals come in "errors", with HTTP 200 or 400: Linear's own code says what they are.
const classify = (status: number, data: any): string | null => {
  const err = data?.errors?.[0];
  if (!err) return null;
  const code = String(err.extensions?.code ?? "").toUpperCase();
  if (code === "RATELIMITED") return "rate_limited";
  if (code === "AUTHENTICATION_ERROR") return "unauthorized";
  if (code === "FORBIDDEN") return "forbidden";
  if (code === "USAGE_LIMIT_EXCEEDED") return "quota_exceeded";
  if (code === "INTERNAL_SERVER_ERROR") return "upstream_unavailable";
  if (/not found/i.test(`${err.message} ${err.extensions?.userPresentableMessage}`)) return "not_found";
  if (/INPUT|GRAPHQL_/.test(code)) return "invalid_input";
  return status < 400 ? "provider_rejected" : null;
};

// Its words, and when the hour's requests come back (X-RateLimit-Requests-Reset, in milliseconds).
const whatItSaid = (res: Response, data: any) => {
  const err = data?.errors?.[0];
  const said = err?.extensions?.userPresentableMessage ?? err?.message;
  const reset = Number(res.headers.get("x-ratelimit-requests-reset") ?? NaN);
  const limited = String(err?.extensions?.code).toUpperCase() === "RATELIMITED" && !res.headers.get("retry-after");
  return said && limited && reset > Date.now() ? `${said} (retry after ${Math.ceil((reset - Date.now()) / 1000)} s)` : said;
};

export async function gql(ctx: Ctx, query: string, variables: Record<string, unknown> = {}, write = false): Promise<any> {
  return (await call(ctx, "POST", "/graphql", { json: { query, variables }, write })).data?.data ?? {};
}

// ENG-12 or a UUID: anything else would only be answered with "not found".
export const issueId = (id: string) => {
  if (!/^([A-Za-z][A-Za-z0-9]*-\d+|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(id)) throw fail("invalid_input", `"${id}" is not an issue's key (ENG-12) or id`);
  return id;
};

export const FIELDS =
  "id identifier title description url priority dueDate createdAt updatedAt state { name type } assignee { name } team { key } project { name } labels { nodes { name } }";
export const issueOf = (x: any) => ({
  id: x.id, identifier: x.identifier, title: x.title, description: x.description ?? "", url: x.url, state: x.state?.name ?? "", stateType: x.state?.type ?? "",
  priority: x.priority ?? 0, assignee: x.assignee?.name ?? null, team: x.team?.key ?? "", project: x.project?.name ?? null, labels: (x.labels?.nodes ?? []).map((l: any) => l.name),
  dueDate: x.dueDate ?? null, createdAt: x.createdAt, updatedAt: x.updatedAt,
});

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://api.linear.app").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: conn.accessToken ? `Bearer ${conn.accessToken}` : conn.apiKey!, accept: "application/json" };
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
      throw fail("upstream_unavailable", `Linear did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = classify(res.status, data) ?? (res.ok ? null : refusedCode(res.status));
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String((whatItSaid(res, data)) ?? `HTTP ${res.status}`).slice(0, 500);
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
