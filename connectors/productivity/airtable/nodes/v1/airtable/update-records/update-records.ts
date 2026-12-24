// airtable/update-records@1: updates up to 10 records by id, or upserts them on fieldsToMergeOn (PATCH with
// performUpsert). Writing the same values again leaves the same records, so a replayed step simply writes again.

type Input = {
  baseId: string;
  table: string;
  records: { id?: string; fields: Record<string, unknown> }[];
  fieldsToMergeOn?: string[];
  typecast?: boolean;
};
type Ctx = { connections?: { airtable?: Conn } };
type Output = { records: Rec[]; createdRecords: string[]; updatedRecords: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.airtable;
  if (!conn?.token) throw new Error("the airtable connection has no token field");
  const upsert = input.fieldsToMergeOn ? { fieldsToMergeOn: input.fieldsToMergeOn } : undefined;
  const out = await airtable(conn, "PATCH", table(input), { records: input.records, performUpsert: upsert, typecast: input.typecast });
  const records: Rec[] = out.records.map(record);
  // Without an upsert Airtable lists no created/updated ids: every record named by id was updated.
  return { records, createdRecords: out.createdRecords ?? [], updatedRecords: out.updatedRecords ?? records.map((r) => r.id) };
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
