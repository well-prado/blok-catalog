// The google-calendar nodes' one call to the Calendar API v3: the bearer token from the step's `calendar` connection, a
// timeout, and Google's error answers mapped to the catalog's common codes. No message carries the token.
export type CalendarCtx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { calendar?: { accessToken?: string; apiBase?: string } };
};

// Tests lower the timeout; nothing else changes it.
export const limits = { timeoutMs: 15_000 };
// Errors raised before a byte reached Google: nothing was sent.
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const RATE_LIMITED = new Set(["rateLimitExceeded", "userRateLimitExceeded"]); // Google says these with a 403 too
const QUOTA = new Set(["quotaExceeded", "dailyLimitExceeded"]); // "Calendar usage limits exceeded": it does not clear by itself soon

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function token(ctx: CalendarCtx): string {
  const t = ctx.connections?.calendar?.accessToken;
  if (!t) throw new Error("the calendar connection has no accessToken field");
  return t;
}

// The answer's status and JSON body; a 2xx and the statuses in `pass` are returned, any other status throws its code.
export async function calendar(
  ctx: CalendarCtx,
  method: string,
  path: string,
  send: { body?: unknown; pass?: number[]; maybe?: string } = {},
): Promise<{ status: number; body: any }> {
  const accessToken = token(ctx);
  const base = (ctx.connections?.calendar?.apiBase ?? "https://www.googleapis.com").replace(/\/+$/, "");
  const maybe = send.maybe ?? "";
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: "application/json",
        ...(send.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: send.body === undefined ? undefined : JSON.stringify(send.body),
      signal: AbortSignal.timeout(limits.timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Google Calendar did not answer in ${limits.timeoutMs / 1000} s${maybe}`);
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `Google Calendar could not be reached (${e.code}); nothing was sent`);
    throw fail("upstream_unavailable", `Google Calendar did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if ((res.status >= 200 && res.status < 300) || send.pass?.includes(res.status)) return { status: res.status, body };

  const err = body?.error;
  const reason = err?.errors?.[0]?.reason;
  const said = String(err?.message ?? `HTTP ${res.status}`).replaceAll(accessToken, "***");
  const s = res.status;
  if (s === 401) throw fail("unauthorized", `${said} (the access token expired or was revoked: refresh it)`);
  if (s === 429 || (s === 403 && RATE_LIMITED.has(reason))) {
    throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  }
  if (s === 403 && QUOTA.has(reason)) throw fail("quota_exceeded", said);
  if (s === 403) throw fail("forbidden", said);
  if (s === 404) throw fail("not_found", said);
  if (s === 409) throw fail("conflict", said);
  if (s >= 400 && s < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${s})${maybe}`);
}

export const seg = (s: string) => encodeURIComponent(s);
