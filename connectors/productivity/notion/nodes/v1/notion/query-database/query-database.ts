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

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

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
    throw fail("notion_unreachable", `Notion did not answer (${e?.code ?? e?.name})${maybe}`);
  }
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (res.ok) return data;
  const said = typeof data?.message === "string" ? data.message : `HTTP ${res.status}`;
  if (res.status === 401) throw fail("notion_unauthorized", said);
  if (res.status === 404) throw fail("notion_not_found", said);
  if (res.status === 429) throw fail("notion_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status < 500) throw fail("notion_refused", said);
  throw fail("notion_unreachable", `${said}${maybe}`);
}
