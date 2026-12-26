// The calcom nodes' one call to the Cal.com API v2: the API key as a bearer token from the step's `calcom` connection,
// the cal-api-version header, a timeout, and Cal.com's error answers mapped to the catalog's common codes. No message
// carries the key.
export type CalcomCtx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { calcom?: { apiKey?: string; webhookSecret?: string; apiBase?: string } };
};

// Tests lower the timeout; nothing else changes it.
export const limits = { timeoutMs: 15_000 };
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export async function calcom(ctx: CalcomCtx, method: string, path: string, apiVersion: string, json?: unknown): Promise<any> {
  const conn = ctx.connections?.calcom;
  if (!conn?.apiKey) throw new Error("the calcom connection has no apiKey field");
  const base = (conn.apiBase ?? "https://api.cal.com").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.apiKey}`, "cal-api-version": apiVersion, accept: "application/json", ...(json === undefined ? {} : { "content-type": "application/json" }) },
      body: json === undefined ? undefined : JSON.stringify(json),
      signal: AbortSignal.timeout(limits.timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Cal.com did not answer in ${limits.timeoutMs / 1000} s`);
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `Cal.com could not be reached (${e.code})`);
    throw fail("upstream_unavailable", `Cal.com did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (res.ok) return body;
  const err = body?.error;
  const said = String(err?.message ?? body?.message ?? `HTTP ${res.status}`).replaceAll(conn.apiKey, "***").replaceAll(conn.webhookSecret || conn.apiKey, "***");
  const s = res.status;
  if (s === 401) throw fail("unauthorized", said);
  if (s === 403) throw fail("forbidden", said);
  if (s === 404) throw fail("not_found", said);
  if (s === 429) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s >= 400 && s < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${s})`);
}
