// The one place the openai nodes talk HTTP to OpenAI (or an OpenAI-compatible provider through apiBase). `post` answers
// the JSON or throws a common code (STANDARD.md) with `retryable` set. A 401 message echoes part of the key, so it is
// never passed on; no message carries the key.

export type Conn = { apiKey?: string; apiBase?: string; organization?: string };
export type Ctx = { connections?: { openai?: Conn } };

const RETRYABLE = new Set(["rate_limited", "upstream_unavailable"]);
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, retryable: RETRYABLE.has(code) });

// The common code for an answer that is not a result.
function codeFor(status: number, err: any): string {
  const kind = `${err?.type ?? ""} ${err?.code ?? ""}`;
  if (status === 429) return /quota|credit|spend|usage_limit|billing/.test(kind) ? "quota_exceeded" : "rate_limited";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 402) return "quota_exceeded";
  if (status >= 400 && status < 500 && status !== 408) return "invalid_input";
  return "upstream_unavailable"; // 408, 5xx, 529
}

export async function post(ctx: Ctx, path: string, body: unknown, timeoutMs: number): Promise<any> {
  const conn = ctx.connections?.openai;
  if (!conn?.apiKey) throw fail("unauthorized", "the openai connection has no apiKey field");
  const apiKey = conn.apiKey;
  const base = (conn.apiBase ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        ...(conn.organization ? { "openai-organization": conn.organization } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `OpenAI did not answer in ${timeoutMs / 1000} s`);
    throw fail("upstream_unavailable", `OpenAI did not answer (${e?.code ?? e?.name})`);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && json) return json;
  const err = json?.error ?? {};
  const message = res.status === 401 ? "the API key was refused" : typeof err.message === "string" ? err.message : "no message";
  const said = `HTTP ${res.status} ${err.code ?? err.type ?? ""}: ${message}`.split(apiKey).join("***");
  const code = codeFor(res.status, err);
  throw fail(code, code === "rate_limited" ? `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)` : said);
}
