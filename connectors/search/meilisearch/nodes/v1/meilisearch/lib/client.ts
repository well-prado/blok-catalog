// The one place the meilisearch nodes talk HTTP to Meilisearch. `meili(ctx)` reads the connection (apiKey and apiBase,
// both required: a self-hosted server or a Meilisearch Cloud project URL) and `call` answers the parsed body of a 2xx or
// throws one of the contracts' common error codes. Never put the key in an error message.

export type Ctx = { connections?: { meilisearch?: { apiKey?: string; apiBase?: string } } };

const TIMEOUT_MS = 10_000;
// A Meilisearch index uid: letters, digits, hyphens and underscores.
const UID = /^[A-Za-z0-9_-]{1,400}$/;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export function checkIndex(index: string) {
  if (!UID.test(index)) throw fail("invalid_input", "index must be a Meilisearch uid: letters, digits, - and _");
}

function codeFor(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export function meili(ctx: Ctx) {
  const conn = ctx.connections?.meilisearch;
  if (!conn?.apiKey) throw fail("unauthorized", "the meilisearch connection has no apiKey field");
  if (!conn.apiBase) throw fail("unauthorized", "the meilisearch connection has no apiBase field (the server or Meilisearch Cloud URL)");
  const base = conn.apiBase.replace(/\/+$/, "");
  const apiKey = conn.apiKey;

  return async function call(method: string, path: string, body: unknown): Promise<any> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(base + path, {
        method,
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Meilisearch did not answer in ${TIMEOUT_MS / 1000} s`);
      // Never the error's own message: it may name the URL.
      throw fail("upstream_unavailable", `Meilisearch did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && parsed !== null) return parsed;
    if (res.ok) throw fail("upstream_unavailable", `Meilisearch answered HTTP ${res.status} with an unreadable body`);
    const said = typeof parsed?.message === "string" ? parsed.message : `HTTP ${res.status}`;
    throw fail(codeFor(res.status), said);
  };
}

// A summarized task as the nodes answer it.
export const enqueued = (task: any, count: number) => ({
  status: "enqueued" as const,
  taskId: String(task?.taskUid ?? task?.uid ?? ""),
  count,
  ...(typeof task?.enqueuedAt === "string" ? { enqueuedAt: task.enqueuedAt } : {}),
});
