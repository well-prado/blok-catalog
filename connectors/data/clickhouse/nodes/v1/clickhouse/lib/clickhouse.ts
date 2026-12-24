// The clickhouse nodes' one call to ClickHouse's HTTP interface: the credential from the step's `clickhouse` connection,
// a time limit, and its refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
export type Conn = { url?: string; user?: string; password?: string; database?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { clickhouse?: Conn } };
export type Summary = { written_rows?: string };
type Send = {
  sql: string;
  params?: Record<string, unknown>;
  settings?: Record<string, string | number>;
  rows?: string; // the data after an INSERT, one JSON object per line
  timeoutSeconds: number;
  lost: string; // what a lost answer means, for the message
};

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

const ESCAPES: Record<string, string> = { "\\": "\\\\", "'": "\\'", "\n": "\\n", "\r": "\\r", "\t": "\\t", "\0": "\\0" };
const escape = (s: string) => s.replace(/[\\'\n\r\t\0]/g, (c) => ESCAPES[c]!);
const nested = (v: unknown): string =>
  v === null ? "NULL"
  : Array.isArray(v) ? `[${v.map(nested).join(",")}]`
  : typeof v === "string" ? `'${escape(v)}'`
  : typeof v === "object" ? `{${Object.entries(v!).map(([k, x]) => `${nested(k)}:${nested(x)}`).join(",")}}`
  : String(v);
// A parameter travels apart from the SQL, in ClickHouse's own text form: a value is never read as SQL.
const param = (v: unknown) => (v === null ? "\\N" : typeof v === "object" ? nested(v) : escape(String(v)));

// A header carries bytes: a password with an accent goes as its UTF-8.
const latin1 = (s: string) => Buffer.from(s, "utf8").toString("latin1");

const UNAUTHORIZED = [192, 193, 194, 516];
const NOT_FOUND = [60, 81];
const CONFLICT = [57, 82];
// Keeper, replicas, the network, the server's own disk or shutdown: not this statement's fault.
const PASSING = [3, 198, 209, 210, 225, 236, 242, 243, 254, 279, 285, 286, 287, 319, 394, 425, 999];

// ClickHouse answers 500 for most refusals, so its own exception code decides, not the HTTP status.
function codeOf(exception: number, status: number, said: string): string {
  if (UNAUTHORIZED.includes(exception)) return "unauthorized";
  if (exception === 497) return "forbidden";
  if (exception === 164) return /Cannot modify/.test(said) ? "forbidden" : "invalid_input";
  if (NOT_FOUND.includes(exception)) return "not_found";
  if (CONFLICT.includes(exception)) return "conflict";
  if (exception === 159 || exception === 160) return "timeout";
  if (exception === 201) return "quota_exceeded";
  if (exception === 202) return "rate_limited"; // too many queries at once: this one never started
  // Merges are behind (it passes), or one insert touches too many partitions (it does not).
  if (exception === 252) return /partitions for (a )?single INSERT/i.test(said) ? "invalid_input" : "upstream_unavailable";
  if (exception === 241) return /\(total\)|total memory limit/i.test(said) ? "upstream_unavailable" : "provider_rejected";
  if (PASSING.includes(exception)) return "upstream_unavailable";
  if (exception) return "invalid_input";
  return status === 401 ? "unauthorized"
    : status === 403 ? "forbidden"
    : status === 404 ? "not_found"
    : status === 429 ? "rate_limited"
    : status >= 500 || status === 408 ? "upstream_unavailable"
    : "provider_rejected";
}

export async function call(ctx: Ctx, send: Send): Promise<{ text: string; summary: Summary }> {
  const conn = ctx.connections?.clickhouse;
  if (!conn?.url) throw new Error("the clickhouse connection has no url field");
  if (!conn.user) throw new Error("the clickhouse connection has no user field");
  const query = new URLSearchParams({ database: conn.database || "default", wait_end_of_query: "1" });
  for (const [k, v] of Object.entries(send.settings ?? {})) query.set(k, String(v));
  for (const [k, v] of Object.entries(send.params ?? {})) query.set(`param_${k}`, param(v));
  if (send.rows !== undefined) query.set("query", send.sql);
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${conn.url.replace(/\/+$/, "")}/?${query}`, {
      method: "POST",
      headers: { "x-clickhouse-user": latin1(conn.user), "x-clickhouse-key": latin1(conn.password ?? "") },
      body: send.rows ?? send.sql,
      // The server stops first (max_execution_time) and says so; this is for one that never answers.
      signal: AbortSignal.timeout((send.timeoutSeconds + 5) * 1000),
    });
    text = await res.text();
  } catch (e: any) {
    // Never the error's own message: it can carry the URL.
    throw fail(e?.name === "TimeoutError" ? "timeout" : "upstream_unavailable", `ClickHouse did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${send.lost}`);
  }
  const exception = Number(res.headers.get("x-clickhouse-exception-code") ?? 0);
  if (res.ok && !exception) return { text, summary: JSON.parse(res.headers.get("x-clickhouse-summary") ?? "{}") };
  let said = text.trim().replace(/^Code: \d+\. DB::Exception: /, "").replace(/ \(version [^)]*\(.*\)\)$/, "").slice(0, 500) || `HTTP ${res.status}`;
  if (conn.password) said = said.replaceAll(conn.password, "***");
  const code = codeOf(exception, res.status, text);
  if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
  throw fail(code, code === "upstream_unavailable" || code === "timeout" ? `${said}${send.lost}` : said);
}
