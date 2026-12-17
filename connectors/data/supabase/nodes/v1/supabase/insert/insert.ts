// supabase/insert@1: inserts rows into a Supabase table through PostgREST (POST /rest/v1/<table>), in one statement.
// The project URL and key come only from the step's `supabase` connection. PostgREST takes no idempotency key, so a
// step that has started before (ctx.stepStarts > 1: a crash or timeout after it began) inserts nothing and answers
// maybe_inserted. supabase/upsert@1 with a key is the write that may run twice.

type Input = { table: string; rows: Record<string, unknown>[]; returning?: boolean };
type Ctx = { stepStarts?: number | null; connections?: { supabase?: { url?: string; serviceKey?: string } } };
type Output = { status: "inserted" | "maybe_inserted"; count?: number; rows?: unknown[] };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.supabase;
  if (!conn?.url || !conn.serviceKey) throw new Error("the supabase connection needs its url and serviceKey fields");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_inserted" };

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${conn.url.replace(/\/+$/, "")}/rest/v1/${encodeURIComponent(input.table)}`, {
      method: "POST",
      headers: {
        apikey: conn.serviceKey,
        authorization: `Bearer ${conn.serviceKey}`,
        "content-type": "application/json",
        prefer: input.returning ? "return=representation" : "return=minimal",
      },
      body: JSON.stringify(input.rows),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("supabase_unreachable", `Supabase did not answer (${e?.code ?? e?.name}); the rows may have been inserted`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 201 || res.status === 200) {
    const out: Output = { status: "inserted", count: input.rows.length };
    return input.returning && Array.isArray(body) ? { ...out, rows: body } : out;
  }

  const said = `${body?.message ?? `HTTP ${res.status}`}${body?.code ? ` (${body.code})` : ""}`;
  if (res.status === 404) throw fail("supabase_not_found", said);
  if (res.status === 429) throw fail("supabase_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("supabase_refused", said);
  throw fail("supabase_unreachable", `${said}; the rows may have been inserted`);
}
