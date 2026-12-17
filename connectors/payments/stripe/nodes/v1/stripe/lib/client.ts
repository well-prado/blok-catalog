// The one place the stripe nodes talk HTTP to Stripe. A write sends ctx.stepKey as Stripe's Idempotency-Key, so a
// retried or replayed step gets the first answer back and never acts twice. Every failure becomes one of five answers:
// acted (the object), refused (stripe_refused / _unauthorized / _not_found: Stripe did nothing), busy
// (stripe_rate_limited), not sent (stripe_unreachable) and maybe acted (stripe_maybe_acted: retry with the same key).
// Never put the key, the request or the URL in an error message.

export type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { stripe?: { secretKey?: string; webhookSecret?: string; apiBase?: string } };
};

const TIMEOUT_MS = 30_000;
// Errors raised before a byte reached Stripe. Anything else may have reached it.
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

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

export async function post(ctx: Ctx, path: string, params: Record<string, unknown>): Promise<any> {
  const conn = ctx.connections?.stripe;
  if (!conn?.secretKey) throw new Error("the stripe connection has no secretKey field");
  const base = (conn.apiBase ?? "https://api.stripe.com").replace(/\/+$/, "");
  const headers: Record<string, string> = {
    authorization: `Bearer ${conn.secretKey}`,
    "content-type": "application/x-www-form-urlencoded",
  };
  if (ctx.stepKey) headers["idempotency-key"] = ctx.stepKey;

  let res: Response;
  let text: string;
  try {
    res = await fetch(base + path, { method: "POST", headers, body: form(params).toString(), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e: any) {
    const what = e?.name === "TimeoutError" ? "timeout" : String(e?.code ?? e?.name);
    if (NEVER_LEFT.has(e?.code)) throw fail("stripe_unreachable", `Stripe could not be reached (${what}); nothing was sent`);
    throw fail("stripe_maybe_acted", `Stripe did not answer (${what}); it may have acted: retry the step, the same idempotency key replays its answer`);
  }
  try {
    text = await res.text();
  } catch {
    throw fail("stripe_maybe_acted", `Stripe's answer was cut (HTTP ${res.status}); it may have acted: retry the step`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.ok && body?.id) return body;
  if (res.ok) throw fail("stripe_maybe_acted", `Stripe answered HTTP ${res.status} without an object; it may have acted: retry the step`);

  const e = body?.error ?? {};
  const said = typeof e.message === "string" ? e.message : `HTTP ${res.status}`;
  // Stripe's 401 message echoes part of the key it was given: never pass it on.
  if (res.status === 401 || res.status === 403) throw fail("stripe_unauthorized", `Stripe refused the secret key (HTTP ${res.status})`);
  if (res.status === 404 || e.code === "resource_missing") throw fail("stripe_not_found", said);
  if (res.status === 409) throw fail("stripe_maybe_acted", `${said} (another request with this idempotency key is running: retry to read its answer)`);
  if (res.status === 429) throw fail("stripe_rate_limited", said);
  if (res.status < 500) {
    const why = [e.code, e.decline_code].filter(Boolean).join("/") || e.type;
    throw fail("stripe_refused", why ? `${said} (${why})` : said);
  }
  throw fail("stripe_maybe_acted", `${said} (HTTP ${res.status}); it may have acted: retry the step, the same idempotency key replays its answer`);
}
