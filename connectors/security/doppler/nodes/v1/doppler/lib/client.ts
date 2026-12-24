// The one place the doppler nodes talk to Doppler's API (https://api.doppler.com/v3, `Authorization: Bearer {token}`):
// `doppler(ctx)` reads the connection and answers `get(path, params)` with the JSON body, or throws one of the
// contracts' common error codes. A service token is scoped to one project and config, so project and config are sent
// only when given. Never put the token, or a secret's value, in an error message.

export type Conn = { token?: string; apiBase?: string };
export type Ctx = { connections?: { doppler?: Conn } };

const TIMEOUT_MS = 10_000;

export const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function codeFor(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export function scope(input: { project?: string; config?: string }): Record<string, string> {
  const out: Record<string, string> = {};
  if (input.project) out.project = input.project;
  if (input.config) out.config = input.config;
  if (Boolean(out.project) !== Boolean(out.config)) throw fail("invalid_input", "give project and config together, or neither (a service token knows its own)");
  return out;
}

export function doppler(ctx: Ctx) {
  const conn = ctx.connections?.doppler;
  if (!conn?.token) throw fail("unauthorized", "the doppler connection has no token field");
  const base = (conn.apiBase ?? "https://api.doppler.com").replace(/\/+$/, "");
  const token = conn.token;
  return async function get(path: string, params: Record<string, string>): Promise<any> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${base}/v3${path}?${new URLSearchParams(params)}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Doppler did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Doppler did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && body && typeof body === "object" && body.success !== false) return body;
    // Doppler's errors: {messages: ["..."], success: false}. Only these words reach the message, never the body.
    const said = Array.isArray(body?.messages) ? body.messages.filter((m: unknown) => typeof m === "string").join("; ") : "";
    throw fail(res.ok ? "upstream_unavailable" : codeFor(res.status), said || `HTTP ${res.status}`);
  };
}
