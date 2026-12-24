// The one place the algolia nodes talk HTTP to Algolia's Search API. `algolia(ctx, "read" | "write")` reads the
// connection (appId and apiKey; apiBase optional) and `call` answers the parsed body of a 2xx or throws one of the
// contracts' common error codes. Without apiBase, writes go to https://{appId}.algolia.net and searches to
// https://{appId}-dsn.algolia.net, as Algolia's own clients do. Never put the key in an error message.

export type Ctx = { connections?: { algolia?: { appId?: string; apiKey?: string; apiBase?: string } } };

const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function codeFor(status: number, said: string) {
  if (status === 401) return "unauthorized";
  if (status === 403) return /quota/i.test(said) ? "quota_exceeded" : "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export const indexPath = (index: string) => `/1/indexes/${encodeURIComponent(index)}`;

export function algolia(ctx: Ctx, use: "read" | "write") {
  const conn = ctx.connections?.algolia;
  if (!conn?.appId) throw fail("unauthorized", "the algolia connection has no appId field");
  if (!conn.apiKey) throw fail("unauthorized", "the algolia connection has no apiKey field");
  const base = (conn.apiBase ?? `https://${conn.appId}${use === "read" ? "-dsn" : ""}.algolia.net`).replace(/\/+$/, "");
  const { appId, apiKey } = conn;

  return async function call(path: string, body: unknown): Promise<any> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, {
        method: "POST",
        headers: { "x-algolia-application-id": appId, "x-algolia-api-key": apiKey, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Algolia did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Algolia did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && parsed !== null) return parsed;
    if (res.ok) throw fail("upstream_unavailable", `Algolia answered HTTP ${res.status} with an unreadable body`);
    const said = typeof parsed?.message === "string" ? parsed.message : `HTTP ${res.status}`;
    throw fail(codeFor(res.status, said), said);
  };
}
