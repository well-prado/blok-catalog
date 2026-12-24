// The jira nodes' one call to Jira: the credential from the step's `jira` connection, a timeout, and its refusals
// mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { site?: string; email?: string; apiToken?: string; webhookSecret?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { jira?: Conn } };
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
  const conn = ctx.connections?.jira;
  if (!conn?.site) throw new Error("the jira connection has no site field");
  if (!conn?.email) throw new Error("the jira connection has no email field");
  if (!conn?.apiToken) throw new Error("the jira connection has no apiToken field");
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

function site(conn: Conn) {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(conn.site ?? "")) throw new Error("the jira connection has no valid site field");
  return `https://${conn.site}.atlassian.net`;
}

// Jira's error answer is {errorMessages: [..], errors: {field: message}}.
function whatItSaid(data: any): string | undefined {
  const fields = Object.entries(data?.errors ?? {}).map(([field, m]) => `${field}: ${m}`);
  return [...(Array.isArray(data?.errorMessages) ? data.errorMessages : []), ...fields].join("; ") || undefined;
}

// Plain text as an Atlassian document: blocks split on blank lines, lines inside a block joined by hard breaks.
export function toAdf(text: string) {
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const line = (t: string, i: number) => [...(i ? [{ type: "hardBreak" }] : []), ...(t ? [{ type: "text", text: t }] : [])];
  return { type: "doc", version: 1, content: blocks.map((x) => ({ type: "paragraph", content: x.split("\n").flatMap(line) })) };
}

// An Atlassian document as plain text, a line for each block.
const BLOCKS = new Set(["paragraph", "heading", "codeBlock", "blockquote", "listItem", "tableRow", "rule"]);
function toText(node: any): string {
  if (!node) return "";
  if (node.type === "hardBreak") return "\n";
  const inner = node.text ?? node.attrs?.text ?? node.attrs?.url ?? (node.content ?? []).map(toText).join("");
  return BLOCKS.has(node.type) && !inner.endsWith("\n") ? `${inner}\n` : inner;
}

export const FIELDS = "summary,description,status,issuetype,priority,assignee,reporter,labels,created,updated,duedate";
export function issuePath(key: string) {
  if (!/^(\d+|[A-Za-z][A-Za-z0-9_]*-\d+)$/.test(key)) throw fail("invalid_input", "issueKey must be an issue's key, like ENG-7, or its id");
  return `/rest/api/3/issue/${key}`;
}
const person = (u: any) => (u ? { accountId: String(u.accountId), name: String(u.displayName ?? "") } : null);
export function issueOf(x: any) {
  const f = x.fields ?? {};
  return {
    id: String(x.id), key: String(x.key), summary: f.summary ?? "", description: typeof f.description === "string" ? f.description : toText(f.description).trim(),
    status: f.status?.name ?? "", statusCategory: f.status?.statusCategory?.name ?? "", type: f.issuetype?.name ?? "", priority: f.priority?.name ?? null,
    assignee: person(f.assignee), reporter: person(f.reporter), labels: f.labels ?? [], createdAt: f.created ?? "", updatedAt: f.updated ?? "",
    dueDate: f.duedate ?? null, fields: f,
  };
}

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? site(conn)).replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { authorization: `Basic ${Buffer.from(`${conn.email}:${conn.apiToken}`).toString("base64")}`, accept: "application/json" };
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
      throw fail("upstream_unavailable", `Jira did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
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
    let said = String((whatItSaid(data)) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.apiToken]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
