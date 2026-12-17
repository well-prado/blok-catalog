// notion/update-page@1: sets property values of a Notion page, or archives/restores it (PATCH /v1/pages/{id}).
// Setting the same values twice leaves the same page, so a replayed step simply updates again.

type Input = { pageId: string; properties?: Record<string, unknown>; archived?: boolean };
type Ctx = { connections?: { notion?: Conn } };
type Output = { id: string; url?: string; lastEditedTime?: string; archived: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.notion;
  if (!conn?.token) throw new Error("the notion connection has no token field");
  const body = { properties: input.properties, archived: input.archived };
  const page = await notion(conn, "PATCH", `/v1/pages/${encodeURIComponent(input.pageId)}`, body);
  return { id: page.id, url: page.url, lastEditedTime: page.last_edited_time, archived: Boolean(page.archived) };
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
