// The one place the stripe nodes talk HTTP to Stripe. A write sends ctx.stepKey as Stripe's Idempotency-Key, so a
// retried or replayed step gets the first answer back and never acts twice. Every failure is a common code
// (STANDARD.md): Stripe did nothing (invalid_input, unauthorized, forbidden, not_found, conflict, provider_rejected),
// try again (rate_limited, upstream_unavailable), or it may have acted (timeout: retry with the same key, which
// replays its answer). Never put the key, the request or the URL in an error message.

export type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { stripe?: { secretKey?: string; webhookSecret?: string; apiBase?: string } };
};

const TIMEOUT_MS = 30_000;
// Errors raised before a byte reached Stripe. Anything else may have reached it.
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
// The same key replays the first answer, so a step that may have acted is safe to retry.
const RETRYABLE = new Set(["rate_limited", "upstream_unavailable", "timeout"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, retryable: RETRYABLE.has(code), ...waitOf(code, message) });
const maybe = (what: string) => fail("timeout", `${what}; Stripe may have acted: retry the step, the same idempotency key replays its answer`);

// Stripe's form encoding: nested objects as metadata[order]=42, arrays as items[0]=x. Absent values are left out.
export function form(params: Record<string, unknown>, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export const post = (ctx: Ctx, path: string, params: Record<string, unknown>) => call(ctx, "POST", path, params);
export const get = (ctx: Ctx, path: string, query: Record<string, unknown> = {}) => call(ctx, "GET", path, query);

export async function call(ctx: Ctx, method: "GET" | "POST" | "DELETE", path: string, params: Record<string, unknown>): Promise<any> {
  const conn = ctx.connections?.stripe;
  if (!conn?.secretKey) throw fail("unauthorized", "the stripe connection has no secretKey field");
  const base = (conn.apiBase ?? "https://api.stripe.com").replace(/\/+$/, "");
  const headers: Record<string, string> = {
    authorization: `Bearer ${conn.secretKey}`,
    "content-type": "application/x-www-form-urlencoded",
  };
  const read = method === "GET";
  if (ctx.stepKey && !read) headers["idempotency-key"] = ctx.stepKey;
  const lost = (what: string) => (read ? fail("timeout", what) : maybe(what));
  const sent = form(params).toString();

  let res: Response;
  let text: string;
  try {
    const url = base + path + (read && sent ? `?${sent}` : "");
    res = await fetch(url, { method, headers, body: read ? undefined : sent, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e: any) {
    const what = e?.name === "TimeoutError" ? "timeout" : String(e?.code ?? e?.name);
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `Stripe could not be reached (${what}); nothing was sent`);
    throw lost(`Stripe did not answer (${what})`);
  }
  try {
    text = await res.text();
  } catch {
    throw lost(`Stripe's answer was cut (HTTP ${res.status})`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.ok && body?.object) return body;
  if (res.ok) throw lost(`Stripe answered HTTP ${res.status} without an object`);
  throw refusal(res.status, body?.error ?? {}, res.headers.get("retry-after"));
}

// A Stripe error answer as a common code. Stripe's 401 message echoes part of the key it was given: never pass it on.
function refusal(status: number, e: any, wait: string | null) {
  const said = typeof e.message === "string" ? e.message : `HTTP ${status}`;
  if (status === 401) return fail("unauthorized", `Stripe refused the secret key (HTTP ${status})`);
  if (status === 403) return fail("forbidden", `Stripe refused this key the request (HTTP ${status}): ${said}`);
  if (status === 404 || e.code === "resource_missing") return fail("not_found", said);
  if (status === 409) return maybe(`${said} (another request with this idempotency key is running)`);
  if (status === 429) return fail("rate_limited", wait ? `${said} (retry after ${wait} s)` : said);
  if (status >= 500) return fail("upstream_unavailable", `${said} (HTTP ${status}); it may have acted: retry the step, the same idempotency key replays its answer`);
  const why = [e.code, e.decline_code].filter(Boolean).join("/") || e.type;
  const message = why ? `${said} (${why})` : said;
  if (status === 402 || e.type === "card_error") return fail("provider_rejected", message);
  if (e.type === "idempotency_error") return fail("conflict", `${message}: this step's idempotency key was used with other parameters`);
  return fail("invalid_input", message);
}
