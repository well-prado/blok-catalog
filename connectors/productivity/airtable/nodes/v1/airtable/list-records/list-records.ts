// airtable/list-records@1: one page of a table's records (GET /v0/{baseId}/{table}). Reads only.

type Input = { baseId: string; table: string; filterByFormula?: string; view?: string; pageSize?: number; offset?: string };
type Ctx = { connections?: { airtable?: Conn } };
type Output = { records: Rec[]; offset: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.airtable;
  if (!conn?.token) throw new Error("the airtable connection has no token field");
  const q = new URLSearchParams();
  for (const k of ["filterByFormula", "view", "pageSize", "offset"] as const) if (input[k] !== undefined) q.set(k, String(input[k]));
  const page = await airtable(conn, "GET", q.size ? `${table(input)}?${q}` : table(input));
  return { records: page.records.map(record), offset: page.offset ?? null };
}

type Conn = { token?: string; apiBase?: string };
type Rec = { id: string; createdTime?: string; fields: unknown };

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
const table = (i: { baseId: string; table: string }) => `/v0/${encodeURIComponent(i.baseId)}/${encodeURIComponent(i.table)}`;
const record = (r: any): Rec => ({ id: r.id, createdTime: r.createdTime, fields: r.fields ?? {} });

// One Airtable API call. A failure becomes a declared code; no message carries the token.
async function airtable(conn: Conn, method: string, path: string, body?: unknown, maybe = ""): Promise<any> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${(conn.apiBase ?? "https://api.airtable.com").replace(/\/+$/, "")}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `Airtable did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (res.ok) return data;
  const type = data?.error?.type;
  const said = data?.error?.message ?? data?.errors?.[0]?.message ?? (typeof data?.error === "string" ? data.error : `HTTP ${res.status}`);
  if (res.status === 401) throw fail("unauthorized", said);
  // Airtable answers an unknown base or table with this 403.
  if (res.status === 404 || type === "INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND") throw fail("not_found", said);
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? 30} s)`);
  if (res.status < 500) throw fail(refusedCode(res.status), said);
  throw fail("upstream_unavailable", `${said}${maybe}`);
}
