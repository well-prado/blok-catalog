// The github nodes' one call to GitHub: the credential from the step's `github` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { token?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { github?: Conn } };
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
  const conn = ctx.connections?.github;
  if (!conn?.token) throw new Error("the github connection has no token field");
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

// GitHub signals its rate limits with a 403 as often as with a 429.
const classify = (status: number, data: any): string | undefined => (status === 403 && /rate limit/i.test(String(data?.message)) ? "rate_limited" : undefined);

// GitHub's message, the first field it names, and when a spent rate limit comes back (x-ratelimit-reset).
function whatItSaid(res: Response, data: any): string | undefined {
  if (!data?.message) return undefined;
  const first = data.errors?.[0];
  const detail = first?.message ?? (first?.field ? `${first.field} ${first.code}` : undefined);
  const reset = res.headers.get("x-ratelimit-remaining") === "0" && !res.headers.has("retry-after") ? Number(res.headers.get("x-ratelimit-reset")) : 0;
  const wait = reset ? ` (retry after ${Math.max(1, reset - Math.floor(Date.now() / 1000))} s)` : "";
  return `${data.message}${detail ? `: ${detail}` : ""}${wait}`;
}

export const at = (i: { owner: string; repo: string }) => `/repos/${encodeURIComponent(i.owner)}/${encodeURIComponent(i.repo)}`;
export const filePath = (path: string) => path.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
export const hasNext = (headers: Headers) => /rel="next"/.test(headers.get("link") ?? "");

type State = "open" | "closed";
export const issueOf = (x: any) => ({
  number: x.number, title: x.title, state: x.state as State, body: x.body ?? "", author: x.user?.login ?? null,
  labels: (x.labels ?? []).map((l: any) => (typeof l === "string" ? l : l.name)), assignees: (x.assignees ?? []).map((u: any) => u.login),
  isPullRequest: Boolean(x.pull_request), comments: x.comments ?? 0, url: x.html_url, createdAt: x.created_at, updatedAt: x.updated_at, closedAt: x.closed_at ?? null,
});
export const pullOf = (x: any) => ({
  number: x.number, title: x.title, state: x.state as State, draft: Boolean(x.draft), merged: Boolean(x.merged_at), body: x.body ?? "",
  author: x.user?.login ?? null, head: x.head.ref, headSha: x.head.sha, base: x.base.ref, url: x.html_url, createdAt: x.created_at, updatedAt: x.updated_at,
});
export const releaseOf = (x: any) => ({
  id: x.id, tag: x.tag_name, name: x.name ?? null, body: x.body ?? null, draft: Boolean(x.draft), prerelease: Boolean(x.prerelease), url: x.html_url,
  publishedAt: x.published_at ?? null, assets: (x.assets ?? []).map((a: any) => ({ name: a.name, size: a.size, url: a.browser_download_url })),
});

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://api.github.com").replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `Bearer ${conn.token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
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
      throw fail("upstream_unavailable", `GitHub did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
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
    for (const secret of [conn.token]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
