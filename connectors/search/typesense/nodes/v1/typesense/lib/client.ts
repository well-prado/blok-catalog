// The one place the typesense nodes talk HTTP to Typesense. `typesense(ctx)` reads the connection (apiKey and apiBase,
// both required: a self-hosted node or a Typesense Cloud cluster URL) and `call` answers the raw text of a 2xx or throws
// one of the contracts' common error codes. Never put the key in an error message.

export type Ctx = { connections?: { typesense?: { apiKey?: string; apiBase?: string } } };

const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function codeFor(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export const collectionPath = (index: string) => `/collections/${encodeURIComponent(index)}/documents`;

export function typesense(ctx: Ctx) {
  const conn = ctx.connections?.typesense;
  if (!conn?.apiKey) throw fail("unauthorized", "the typesense connection has no apiKey field");
  if (!conn.apiBase) throw fail("unauthorized", "the typesense connection has no apiBase field (the node or cluster URL)");
  const base = conn.apiBase.replace(/\/+$/, "");
  const apiKey = conn.apiKey;

  return async function call(method: string, path: string, body?: string, contentType = "application/json"): Promise<string> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, {
        method,
        headers: { "x-typesense-api-key": apiKey, ...(body === undefined ? {} : { "content-type": contentType }) },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Typesense did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Typesense did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    if (res.ok) return text;
    let said = `HTTP ${res.status}`;
    try {
      const m = JSON.parse(text)?.message;
      if (typeof m === "string") said = m;
    } catch {}
    throw fail(codeFor(res.status), said);
  };
}

export function json(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    throw fail("upstream_unavailable", "Typesense answered with an unreadable body");
  }
}
