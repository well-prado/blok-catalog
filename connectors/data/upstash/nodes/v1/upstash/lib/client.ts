// The one place the upstash nodes talk to the Upstash Redis REST API: POST {url} with the command as a JSON array and
// `Authorization: Bearer {token}`. `upstash(ctx)` reads the connection (url and token, both required) and `run` answers
// the command's result or throws one of the contracts' common error codes. Never put the token in an error message.

export type Ctx = { connections?: { upstash?: { url?: string; token?: string } } };

const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export function checkKey(key: string) {
  if (typeof key !== "string" || !key) throw fail("invalid_input", "key must be a non-empty string");
}

function codeFor(status: number, said: string) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  // Upstash says a plan limit (daily requests, bandwidth, storage) in the error text.
  if (/max .*limit exceeded|quota/i.test(said) && status !== 429) return "quota_exceeded";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export function upstash(ctx: Ctx) {
  const conn = ctx.connections?.upstash;
  if (!conn?.token) throw fail("unauthorized", "the upstash connection has no token field");
  if (!conn.url) throw fail("unauthorized", "the upstash connection has no url field (the database's REST URL)");
  const url = conn.url.replace(/\/+$/, "") + "/";
  const token = conn.token;

  return async function run(command: (string | number)[]): Promise<unknown> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Upstash did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Upstash did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && body && "result" in body) return body.result;
    const said = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
    if (res.ok) throw fail(typeof body?.error === "string" ? codeFor(400, said) : "upstream_unavailable", said);
    throw fail(codeFor(res.status, said), said);
  };
}
