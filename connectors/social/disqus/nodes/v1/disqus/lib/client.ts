// The disqus nodes' one call to Disqus: the credential from the step's `disqus` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { secretKey?: string; accessToken?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { disqus?: Conn } };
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
  const conn = ctx.connections?.disqus;
  if (!conn?.secretKey) throw new Error("the disqus connection has no secretKey field");
  if (!conn?.accessToken) throw new Error("the disqus connection has no accessToken field");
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

const CODES: Record<number, string> = {
  4: "unauthorized", 5: "unauthorized", 8: "not_found", 9: "forbidden", 11: "forbidden", 12: "forbidden", 13: "rate_limited", 14: "rate_limited", 17: "forbidden", 18: "unauthorized", 22: "forbidden", 23: "forbidden",
};
const classify = (status: number, data: any): string | undefined => (status < 400 ? undefined : CODES[data?.code]);
export const postOf = (x: any) => ({
  postId: x.id, threadId: String(x.thread?.id ?? x.thread), parentId: x.parent ? String(x.parent) : null, author: x.author?.name ?? "", text: x.raw_message ?? "", createdAt: `${x.createdAt}Z`, likes: x.likes ?? 0,
  approved: x.isApproved, spam: x.isSpam, deleted: x.isDeleted,
});
export const threadOf = (x: any) => ({
  threadId: x.id, title: x.title ?? "", url: x.link ?? null, identifiers: x.identifiers ?? [], posts: x.posts ?? 0, likes: x.likes ?? 0, closed: x.isClosed ?? false, createdAt: `${x.createdAt}Z`,
});

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? "https://disqus.com/api/3.0").replace(/\/+$/, "");
  const query = pairs({ ...send.query, api_secret: conn.secretKey, access_token: conn.accessToken }).toString();
  const headers: Record<string, string> = { accept: "application/json" };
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
      throw fail("upstream_unavailable", `Disqus did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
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
    let said = String(((typeof data?.response === "string" ? data.response : undefined)) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.secretKey, conn.accessToken]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
