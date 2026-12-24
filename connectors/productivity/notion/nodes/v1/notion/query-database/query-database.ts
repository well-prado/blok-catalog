// notion/query-database@1: one page of a Notion database's pages (POST /v1/databases/{id}/query). Reads only.

type Input = { databaseId: string; filter?: object; sorts?: object[]; pageSize?: number; startCursor?: string };
type Ctx = { connections?: { notion?: Conn } };
type Page = { id: string; url?: string; createdTime?: string; lastEditedTime?: string; archived?: boolean; properties: unknown };
type Output = { results: Page[]; nextCursor: string | null; hasMore: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.notion;
  if (!conn?.token) throw new Error("the notion connection has no token field");
  const body = { filter: input.filter, sorts: input.sorts, page_size: input.pageSize, start_cursor: input.startCursor };
  const list = await notion(conn, "POST", `/v1/databases/${encodeURIComponent(input.databaseId)}/query`, body);
  return {
    results: list.results.map((p: any) => ({
      id: p.id,
      url: p.url,
      createdTime: p.created_time,
      lastEditedTime: p.last_edited_time,
      archived: p.archived,
      properties: p.properties,
    })),
    nextCursor: list.next_cursor ?? null,
    hasMore: Boolean(list.has_more),
  };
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
