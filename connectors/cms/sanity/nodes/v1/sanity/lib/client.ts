// The one place the sanity nodes talk to Sanity's HTTP API (https://{projectId}.api.sanity.io/v{apiVersion}/data/...):
// `sanity(ctx)` reads the connection (projectId, dataset; token and apiVersion optional, apiBase for the fake) and
// answers `send(method, path, query, body?)` with the JSON body, or throws one of the contracts' common error codes.
// Never put the token in an error message.

export type Conn = { projectId?: string; dataset?: string; token?: string; apiVersion?: string; apiBase?: string };
export type Ctx = { connections?: { sanity?: Conn } };

const TIMEOUT_MS = 15_000;
export const DEFAULT_API_VERSION = "2025-02-19";

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function codeFor(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

// Sanity answers {error: {description, type}} (a query or mutation error) or {statusCode, error, message}.
function said(status: number, body: any): string {
  const e = body?.error;
  if (e && typeof e === "object")
    return [e.type, e.description ?? e.message].filter((s) => typeof s === "string" && s).join(": ") || `HTTP ${status}`;
  return [typeof e === "string" ? e : "", typeof body?.message === "string" ? body.message : ""].filter(Boolean).join(": ") || `HTTP ${status}`;
}

export function apiVersionOf(v?: string): string {
  const version = (v ?? DEFAULT_API_VERSION).trim().replace(/^v/i, "");
  if (!/^(1|X|\d{4}-\d{2}-\d{2})$/.test(version)) throw fail("invalid_input", `apiVersion ${JSON.stringify(v)} is not a date (2025-02-19), 1 or X`);
  return version;
}

export function sanity(ctx: Ctx, opts: { needToken?: boolean } = {}) {
  const conn = ctx.connections?.sanity;
  if (!conn?.projectId) throw fail("unauthorized", "the sanity connection has no projectId field");
  if (!conn.dataset) throw fail("unauthorized", "the sanity connection has no dataset field");
  if (opts.needToken && !conn.token) throw fail("unauthorized", "the sanity connection has no token field (a write needs an Editor token)");
  if (!/^[a-z0-9]+$/i.test(conn.projectId) || !/^[a-z0-9_-]+$/i.test(conn.dataset))
    throw fail("unauthorized", "the sanity connection's projectId or dataset is not a Sanity name");
  const base = (conn.apiBase ?? `https://${conn.projectId}.api.sanity.io`).replace(/\/+$/, "");
  const version = apiVersionOf(conn.apiVersion);
  const token = conn.token;
  const dataset = conn.dataset;

  async function send(method: string, path: string, query: URLSearchParams, body?: unknown): Promise<any> {
    const qs = query.toString();
    const headers: Record<string, string> = { accept: "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${base}/v${version}${path}${qs ? `?${qs}` : ""}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Sanity did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Sanity did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && json && typeof json === "object") return json;
    throw fail(res.ok ? "upstream_unavailable" : codeFor(res.status), said(res.status, json));
  }

  return { dataset, send };
}
