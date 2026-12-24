// notion/create-page@1: creates a page in a Notion database (POST /v1/pages).
// The token comes only from the step's `notion` connection. Notion takes no idempotency key, so a step that has started
// before (ctx.stepStarts > 1: a crash or timeout after it began) creates nothing and answers maybe_created.

type Input = { databaseId: string; properties: Record<string, unknown>; children?: unknown[] };
type Ctx = { stepStarts?: number | null; connections?: { notion?: Conn } };
type Output = { status: "created" | "maybe_created"; id?: string; url?: string; createdTime?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.notion;
  if (!conn?.token) throw new Error("the notion connection has no token field");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const body = { parent: { database_id: input.databaseId }, properties: input.properties, children: input.children };
  const page = await notion(conn, "POST", "/v1/pages", body, "; the page may have been created");
  return { status: "created", id: page.id, url: page.url, createdTime: page.created_time };
}

type Conn = { token?: string; apiBase?: string };

const NOTION_VERSION = "2022-06-28";
const TIMEOUT_MS = 10_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// A refused request's HTTP status as the catalog's common code (STANDARD.md).
const refusedCode = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : "provider_rejected";

// One Notion API call. A failure becomes a declared code; no message carries the token.
async function notion(conn: Conn, method: string, path: string, body: unknown, maybe = ""): Promise<any> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${(conn.apiBase ?? "https://api.notion.com").replace(/\/+$/, "")}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.token}`, "notion-version": NOTION_VERSION, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `Notion did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (res.ok) return data;
  const said = typeof data?.message === "string" ? data.message : `HTTP ${res.status}`;
  if (res.status === 401) throw fail("unauthorized", said);
  if (res.status === 404) throw fail("not_found", said);
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status < 500) throw fail(refusedCode(res.status), said);
  throw fail("upstream_unavailable", `${said}${maybe}`);
}
