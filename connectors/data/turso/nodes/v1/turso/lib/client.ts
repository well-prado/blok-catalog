// The one place the turso nodes talk to Turso: libSQL's HTTP API (Hrana over HTTP, v2), POST {base}/v2/pipeline with
// `Authorization: Bearer {authToken}`. `pipeline(ctx)` reads the connection (url and authToken, apiBase optional) and
// answers the pipeline's results, or throws one of the contracts' common error codes. Values go out and come back as
// Hrana values ({type: "integer", value: "42"}): `toHrana` and `fromHrana` convert them. Never put the token in an error.

export type Conn = { url?: string; authToken?: string; apiBase?: string };
export type Ctx = { connections?: { turso?: Conn } };
export type Args = unknown[] | Record<string, unknown>;
export type Stmt = { sql: string; args?: Args };
export type Result = { columns: string[]; rows: Record<string, unknown>[]; rowsAffected: number; lastInsertRowid?: string };

const TIMEOUT_MS = 15_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// libsql://host is the same database as https://host; http:// stays (a local sqld). The tests set apiBase.
export function baseUrl(conn: Conn): string {
  const raw = (conn.apiBase ?? conn.url ?? "").trim();
  const url = raw.replace(/^libsql:\/\//i, "https://").replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]/i.test(url)) throw fail("unauthorized", "the turso connection's url must be libsql://<host> or https://<host>");
  return url;
}

export function toHrana(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) return { type: "null" };
  if (typeof v === "boolean") return { type: "integer", value: v ? "1" : "0" };
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw fail("invalid_input", `an argument is ${v}, which SQLite cannot store`);
    return Number.isInteger(v) ? { type: "integer", value: String(v) } : { type: "float", value: v };
  }
  if (typeof v === "string") return { type: "text", value: v };
  throw fail("invalid_input", "an argument must be a string, number, boolean or null (send JSON as a string)");
}

// An integer that fits a JS number comes back as a number, a larger one as its decimal string; a blob as base64.
export function fromHrana(v: any): unknown {
  switch (v?.type) {
    case "integer": {
      const n = Number(v.value);
      return Number.isSafeInteger(n) ? n : String(v.value);
    }
    case "float":
      return Number(v.value);
    case "text":
      return String(v.value);
    case "blob":
      return String(v.base64 ?? "");
    default:
      return null;
  }
}

export function stmtOf(s: Stmt): Record<string, unknown> {
  if (typeof s.sql !== "string" || !s.sql.trim()) throw fail("invalid_input", "sql must be a non-empty string");
  const out: Record<string, unknown> = { sql: s.sql, want_rows: true };
  if (Array.isArray(s.args)) out.args = s.args.map(toHrana);
  else if (s.args && typeof s.args === "object")
    out.named_args = Object.entries(s.args).map(([name, value]) => ({ name: /^[:@$]/.test(name) ? name : `:${name}`, value: toHrana(value) }));
  return out;
}

export function resultOf(r: any): Result {
  const columns: string[] = (r?.cols ?? []).map((c: any, i: number) => (typeof c?.name === "string" ? c.name : `column${i}`));
  const rows = (r?.rows ?? []).map((row: any[]) => Object.fromEntries(columns.map((name, i) => [name, fromHrana(row?.[i])])));
  const out: Result = { columns, rows, rowsAffected: Number(r?.affected_row_count ?? 0) };
  if (r?.last_insert_rowid !== null && r?.last_insert_rowid !== undefined) out.lastInsertRowid = String(r.last_insert_rowid);
  return out;
}

// A statement's error ({message, code: "SQLITE_CONSTRAINT_UNIQUE"}) to a common code.
export function sqlFailure(err: any, where = ""): Error {
  const code = String(err?.code ?? "");
  const said = `${where}${typeof err?.message === "string" ? err.message : "the statement failed"}`;
  if (/^SQLITE_CONSTRAINT/.test(code) || /constraint failed/i.test(said)) return fail("conflict", said);
  if (/^SQLITE_(BUSY|LOCKED)/.test(code)) return fail("upstream_unavailable", said);
  if (/BLOCKED|QUOTA/i.test(code)) return fail("quota_exceeded", said);
  if (/^SQLITE_(AUTH|PERM|READONLY)/.test(code)) return fail("forbidden", said);
  return fail("invalid_input", said);
}

function codeFor(status: number, said: string) {
  // A token that is no JWT at all is a 400 "JWT error: InvalidToken"; a well-formed wrong one is a 401.
  if (status === 401 || (status === 400 && /^JWT error/.test(said))) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export function pipeline(ctx: Ctx) {
  const conn = ctx.connections?.turso;
  if (!conn?.authToken) throw fail("unauthorized", "the turso connection has no authToken field");
  if (!conn.url && !conn.apiBase) throw fail("unauthorized", "the turso connection has no url field (the database URL)");
  const url = `${baseUrl(conn)}/v2/pipeline`;
  const token = conn.authToken;

  return async function send(requests: Record<string, unknown>[]): Promise<any[]> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ baton: null, requests: [...requests, { type: "close" }] }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Turso did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Turso did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && Array.isArray(body?.results)) return body.results;
    const said = typeof body?.message === "string" ? body.message : typeof body?.error === "string" ? body.error : text.trim().slice(0, 200) || `HTTP ${res.status}`;
    throw fail(res.ok ? "upstream_unavailable" : codeFor(res.status, said), said);
  };
}
