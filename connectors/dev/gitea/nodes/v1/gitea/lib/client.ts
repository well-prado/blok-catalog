// The gitea nodes' one call to Gitea: the credential from the step's `gitea` connection, a timeout, and its
// refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { url?: string; token?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { gitea?: Conn } };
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
  const conn = ctx.connections?.gitea;
  if (!conn?.url) throw new Error("the gitea connection has no url field");
  if (!conn?.token) throw new Error("the gitea connection has no token field");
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

export const at = (repo: string, path: string) => `/repos/${repo.split("/").map(encodeURIComponent).join("/")}${path}`;
export const files = (path: string) => path.split("/").filter(Boolean).map(encodeURIComponent).join("/");

export const issueOf = (x: any) => ({
  number: x.number, title: x.title, body: x.body ?? "", state: x.state, labels: (x.labels ?? []).map((l: any) => l.name as string), assignees: (x.assignees ?? []).map((u: any) => u.login as string),
  author: x.user?.login ?? "", dueDate: x.due_date ?? null, url: x.html_url, createdAt: x.created_at, updatedAt: x.updated_at,
});
export const pullOf = (x: any) => ({
  number: x.number, title: x.title, state: x.state, draft: x.draft === true, merged: x.merged === true, sourceBranch: x.head?.ref ?? "", targetBranch: x.base?.ref ?? "", author: x.user?.login ?? "",
  url: x.html_url, updatedAt: x.updated_at,
});

// Gitea takes labels by their id: this finds them by name, in the repository and then in its organization.
export async function labelIds(ctx: Ctx, repo: string, names?: string[]) {
  if (!names?.length) return names;
  const ids = new Map<string, number>();
  const read = async (path: string) => {
    for (let page = 1; ; page++) {
      const { data } = await call(ctx, "GET", path, { query: { page, limit: 50 } });
      for (const x of data) ids.set(x.name, ids.get(x.name) ?? x.id);
      if (data.length < 50 || names.every((x) => ids.has(x))) return;
    }
  };
  await read(at(repo, "/labels"));
  if (names.some((x) => !ids.has(x))) await read(`/orgs/${encodeURIComponent(repo.split("/")[0]!)}/labels`).catch((e) => { if (e.code !== "not_found") throw e; });
  const missing = names.filter((x) => !ids.has(x));
  if (missing.length) throw fail("invalid_input", `${repo} has no label ${missing.join(", ")}`);
  return names.map((x) => ids.get(x)!);
}

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (`${conn.url!.replace(/\/+$/, "")}/api/v1`).replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `token ${conn.token}`, accept: "application/json" };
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
      throw fail("upstream_unavailable", `Gitea did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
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
    let said = String((data?.message) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.token, conn.webhookSecret]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
