// The one place the plane nodes talk HTTP to the Plane public API v1 (header X-API-Key). `get`, `post` and `patch`
// throw the contract's codes for an outside failure; `post` answers a 409 as it came (the nodes read it as "already
// exists"). Never put the API key in an error message.

export type Conn = { apiKey?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; attempt?: number; stepStarts?: number | null; connections?: { plane?: Conn } };
export type Answer = { status: number; body: any };

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });
export const isUuid = (s: unknown) => typeof s === "string" && UUID.test(s);

export function checkIds(ids: Record<string, unknown>) {
  for (const [name, v] of Object.entries(ids)) {
    if (v === undefined) continue;
    const list = Array.isArray(v) ? v : [v];
    if (!list.every(isUuid)) throw fail("invalid_input", `${name} must be ${Array.isArray(v) ? "a list of UUIDs" : "a UUID"}`);
  }
}

export function checkSlug(slug: unknown) {
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) throw fail("invalid_input", "workspaceSlug must be the workspace's slug, as in its URL");
}

// Plain text as Plane's HTML: a <p> per block separated by a blank line, <br /> per line, everything escaped.
export function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((b) => `<p>${b.split("\n").map(esc).join("<br />")}</p>`).join("");
}

type Method = "GET" | "POST" | "PATCH";

export function plane(ctx: Ctx) {
  const conn = ctx.connections?.plane;
  if (!conn?.apiKey) throw new Error("the plane connection has no apiKey field");
  const base = (conn.apiBase ?? "https://api.plane.so").replace(/\/+$/, "");
  const apiKey = conn.apiKey;

  async function call(method: Method, path: string, body: unknown, what: string): Promise<Answer> {
    let res: Response;
    let text: string;
    const headers: Record<string, string> = { "x-api-key": apiKey, accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    try {
      res = await fetch(base + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") {
        const hint = method === "GET" ? `while reading ${what}` : method === "PATCH" ? `a retry finds the ${what} updated or sets it` : `a retry finds the ${what} if it was made`;
        throw fail("timeout", `Plane did not answer in ${TIMEOUT_MS / 1000} s${method === "GET" ? ` ${hint}` : `; ${hint}`}`);
      }
      const why = NEVER_LEFT.has(e?.code)
        ? "nothing was sent"
        : method === "GET"
          ? "nothing was changed"
          : method === "PATCH"
            ? `a retry finds the ${what} updated or sets it`
            : `a retry finds the ${what} if it was made`;
      throw fail("upstream_unavailable", `Plane could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); ${why}`);
    }
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok || (method === "POST" && res.status === 409)) return { status: res.status, body: data };
    throw planeError(res, data, what, method);
  }

  return {
    get: (path: string, what: string) => call("GET", path, undefined, what),
    post: (path: string, body: unknown, what: string) => call("POST", path, body, what),
    patch: (path: string, body: unknown, what: string) => call("PATCH", path, body, what),
  };
}

// Plane says {detail} or {error}, or a field's list of messages ({"name": ["This field is required."]}).
function planeError(res: Response, data: any, what: string, method: Method): Error {
  const fields = data && typeof data === "object" && !data.detail && !data.error
    ? Object.entries(data).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(" ") : String(v)}`).join("; ")
    : "";
  const said = String(data?.detail ?? data?.error ?? (fields || `HTTP ${res.status}`));
  const s = res.status;
  if (s === 429) {
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const wait = res.headers.get("retry-after") ?? (reset ? String(Math.max(0, reset - Math.floor(Date.now() / 1000))) : "?");
    return fail("rate_limited", `${said} (retry after ${wait} s)`);
  }
  if (s === 401) return fail("unauthorized", said);
  if (s === 403) return fail("forbidden", said);
  if (s === 404) return fail("not_found", said);
  if (s === 409) return fail("conflict", said);
  if (s < 500) return fail("invalid_input", said);
  if (method === "GET") return fail("upstream_unavailable", said);
  const hint = method === "PATCH" ? `a retry finds the ${what} updated or sets it` : `a retry finds the ${what} if it was made`;
  return fail("upstream_unavailable", `${said}; ${hint}`);
}
