// The one place the voyage nodes talk HTTP to the Voyage AI API. Every failure becomes one of the contracts' codes; no
// message carries the API key. Nothing a call does changes anything outside it, so a retry is always safe.

export type Conn = { apiKey?: string; apiBase?: string };
export type Ctx = { connections?: { voyage?: Conn } };

export const settings = { timeoutMs: 30_000 }; // tests shorten it

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export const positive = (v: unknown, what: string) => {
  if (v !== undefined && (!Number.isInteger(v) || (v as number) < 1)) throw fail("invalid_input", `${what} must be a positive integer`);
};

export function texts(v: unknown, what: string, nonEmpty: boolean): string[] {
  if (!Array.isArray(v) || !v.length || v.length > 1000 || !v.every((s) => typeof s === "string" && (!nonEmpty || s.length > 0)))
    throw fail("invalid_input", `${what} must be a list of 1 to 1000 ${nonEmpty ? "non-empty " : ""}strings`);
  return v;
}

export function voyage(ctx: Ctx) {
  const conn = ctx.connections?.voyage;
  if (!conn?.apiKey) throw fail("unauthorized", "the voyage connection has no apiKey");
  const key = conn.apiKey;
  const base = (conn.apiBase ?? "https://api.voyageai.com").replace(/\/+$/, "");

  return async function post(path: string, body: Record<string, unknown>): Promise<any> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(settings.timeoutMs),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Voyage AI did not answer within ${settings.timeoutMs} ms`);
      throw fail("upstream_unavailable", `Voyage AI could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
    }
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {}
    if (res.ok && Array.isArray(json?.data)) return json;
    const detail = typeof json?.detail === "string" ? json.detail : res.ok ? "an answer without data" : "no message";
    const said = `HTTP ${res.status}: ${detail}`.split(key).join("***");
    const s = res.status;
    if (s === 401) throw fail("unauthorized", "Voyage AI refused the API key (HTTP 401)");
    if (s === 403) throw fail("forbidden", said);
    if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
    if (s >= 400 && s < 500 && s !== 408) throw fail("invalid_input", said);
    throw fail("upstream_unavailable", said);
  };
}
