// The google-contacts nodes' one call to the Google People API: the credential from the step's `google`
// connection, a timeout, and its refusals mapped to the catalog's common codes (STANDARD.md). No message carries a
// secret.
export type Conn = { accessToken?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { google?: Conn } };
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
  const conn = ctx.connections?.google;
  if (!conn?.accessToken) throw new Error("the google connection has no accessToken field");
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

// Google answers a spent quota and a rate limit with 403 too; the reason says which.
const classify = (status: number, data: any): string | undefined => {
  if (status !== 403) return undefined;
  const reason = data?.error?.errors?.[0]?.reason ?? data?.error?.status;
  if (["rateLimitExceeded", "userRateLimitExceeded", "RESOURCE_EXHAUSTED"].includes(reason)) return "rate_limited";
  return ["quotaExceeded", "dailyLimitExceeded"].includes(reason) ? "quota_exceeded" : undefined;
};

export const FIELDS = "names,emailAddresses,phoneNumbers,organizations";

export const contactOf = (p: any) => ({
  id: p.resourceName, name: p.names?.[0]?.displayName ?? "", emails: (p.emailAddresses ?? []).map((x: any) => x.value), phones: (p.phoneNumbers ?? []).map((x: any) => x.value),
  company: p.organizations?.[0]?.name ?? null, jobTitle: p.organizations?.[0]?.title ?? null,
});

export type Fields = { firstName?: string; lastName?: string; emails?: string[]; phones?: string[]; company?: string; jobTitle?: string };
// Only the groups that were given: an update writes each group whole.
export const personOf = (f: Fields) => ({
  ...(f.firstName !== undefined || f.lastName !== undefined ? { names: [{ givenName: f.firstName, familyName: f.lastName }] } : {}),
  ...(f.emails ? { emailAddresses: f.emails.map((value) => ({ value })) } : {}),
  ...(f.phones ? { phoneNumbers: f.phones.map((value) => ({ value })) } : {}),
  ...(f.company !== undefined || f.jobTitle !== undefined ? { organizations: [{ name: f.company, title: f.jobTitle }] } : {}),
});

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://people.googleapis.com").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `Bearer ${conn.accessToken}`, accept: "application/json" };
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
      throw fail("upstream_unavailable", `the Google People API did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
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
    let said = String((data?.error?.message) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.accessToken]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
