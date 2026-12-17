// supabase/upsert@1: inserts rows or updates the ones whose conflict columns match (PostgREST POST /rest/v1/<table>
// with Prefer: resolution=merge-duplicates), in one statement. The project URL and key come only from the step's
// `supabase` connection. Writing the same rows again leaves the same table, so it runs on every start of its step.

type Input = { table: string; rows: Record<string, unknown>[]; onConflict?: string; returning?: boolean };
type Ctx = { connections?: { supabase?: { url?: string; serviceKey?: string } } };
type Output = { count: number; rows?: unknown[] };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.supabase;
  if (!conn?.url || !conn.serviceKey) throw new Error("the supabase connection needs its url and serviceKey fields");

  const query = input.onConflict ? `?${new URLSearchParams({ on_conflict: input.onConflict })}` : "";
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${conn.url.replace(/\/+$/, "")}/rest/v1/${encodeURIComponent(input.table)}${query}`, {
      method: "POST",
      headers: {
        apikey: conn.serviceKey,
        authorization: `Bearer ${conn.serviceKey}`,
        "content-type": "application/json",
        prefer: `resolution=merge-duplicates,${input.returning ? "return=representation" : "return=minimal"}`,
      },
      body: JSON.stringify(input.rows),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("supabase_unreachable", `Supabase did not answer (${e?.code ?? e?.name}); the rows may have been written`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 201 || res.status === 200) {
    return input.returning && Array.isArray(body) ? { count: input.rows.length, rows: body } : { count: input.rows.length };
  }

  const said = `${body?.message ?? `HTTP ${res.status}`}${body?.code ? ` (${body.code})` : ""}`;
  if (res.status === 404) throw fail("supabase_not_found", said);
  if (res.status === 429) throw fail("supabase_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("supabase_refused", said);
  throw fail("supabase_unreachable", `${said}; the rows may have been written`);
}
