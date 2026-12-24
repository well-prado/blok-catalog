// The one place the google-maps nodes talk HTTP to Google. Both are reads: a retry repeats nothing outside.
// The API key travels in the Geocoding URL (Google's only way for that API) or the X-Goog-Api-Key header (Routes):
// never put the URL, the key or a fetch error's own message in an error.

export type Conn = { apiKey?: string; apiBase?: string };
export type Ctx = { connections?: { googleMaps?: Conn } };
export type Answer = { status: number; body: any; retryAfter: string | null };

const TIMEOUT_MS = 10_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn & { apiKey: string } {
  const conn = ctx.connections?.googleMaps;
  if (!conn?.apiKey) throw new Error("the googleMaps connection has no apiKey field");
  return conn as Conn & { apiKey: string };
}

// The base to call: the connection's apiBase (a proxy, or the fake) for every API, else Google's host for this one.
export const base = (conn: Conn, google: string) => (conn.apiBase ?? google).replace(/\/+$/, "");

// Google's own words, with the key cut out should an answer ever echo it.
export const words = (text: unknown, key: string, fallback: string) =>
  typeof text === "string" && text ? text.split(key).join("***") : fallback;

export async function call(url: string, init: RequestInit): Promise<Answer> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Google Maps did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `Google Maps could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: res.status, body, retryAfter: res.headers.get("retry-after") };
}

// An HTTP failure (not Geocoding's status field) as one of the common codes.
export function httpFailure(a: Answer, key: string): Error {
  const err = a.body?.error ?? {};
  const said = words(err.message ?? a.body?.error_message, key, `HTTP ${a.status}`);
  const reasons: string[] = (err.details ?? []).map((d: any) => d?.reason).filter(Boolean);
  if (a.status === 401 || reasons.includes("API_KEY_INVALID")) return fail("unauthorized", `Google refused the API key: ${said}`);
  if (a.status === 403) return fail("forbidden", said);
  if (a.status === 429) return fail("rate_limited", `${said} (retry after ${a.retryAfter ?? "?"} s)`);
  if (a.status >= 400 && a.status < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said} (HTTP ${a.status})`);
}
