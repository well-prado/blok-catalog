// supabase/select@1: reads rows from a Supabase table through PostgREST (GET /rest/v1/<table>).
// The project URL and key come only from the step's `supabase` connection. It only reads, so it runs on every start.

type Input = { table: string; select?: string; filters?: string[]; order?: string; limit?: number };
type Ctx = { connections?: { supabase?: { url?: string; serviceKey?: string } } };
type Output = { rows: unknown[] };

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

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.supabase;
  if (!conn?.url || !conn.serviceKey) throw new Error("the supabase connection needs its url and serviceKey fields");

  const query = new URLSearchParams({ select: input.select ?? "*" });
  for (const f of input.filters ?? []) {
    const at = f.indexOf("=");
    query.append(f.slice(0, at), f.slice(at + 1));
  }
  if (input.order) query.set("order", input.order);
  if (input.limit) query.set("limit", String(input.limit));
  const url = `${conn.url.replace(/\/+$/, "")}/rest/v1/${encodeURIComponent(input.table)}?${query}`;

  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      headers: { apikey: conn.serviceKey, authorization: `Bearer ${conn.serviceKey}`, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `Supabase did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && Array.isArray(body)) return { rows: body };

  const said = `${body?.message ?? `HTTP ${res.status}`}${body?.code ? ` (${body.code})` : ""}`;
  if (res.status === 404) throw fail("not_found", said);
  if (res.status === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status < 500) throw fail(refusedCode(res.status), said);
  throw fail("upstream_unavailable", said);
}
