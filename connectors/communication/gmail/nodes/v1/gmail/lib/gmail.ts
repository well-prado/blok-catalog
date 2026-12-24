// The gmail nodes' one call to the Gmail API: the bearer token from the step's `gmail` connection, a timeout, and
// Google's error answers mapped to the STANDARD.md common codes. No message carries the token.
export type GmailCtx = {
  stepStarts?: number | null;
  connections?: { gmail?: { accessToken?: string; apiBase?: string } };
};

const TIMEOUT_MS = 30_000;
const RATE_LIMITED = new Set(["rateLimitExceeded", "userRateLimitExceeded"]); // Gmail says these with a 403 too
const QUOTA = new Set(["dailyLimitExceeded", "quotaExceeded"]); // the account's sending limit: it does not come back soon

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function refusal(status: number, reason: string, said: string, maybe: string) {
  if (status === 429 || RATE_LIMITED.has(reason)) return fail("rate_limited", said);
  if (QUOTA.has(reason)) return fail("quota_exceeded", said);
  if (status === 401) return fail("unauthorized", said); // expired or revoked: refresh it and retry
  if (status === 403) return fail("forbidden", said);
  if (status === 404) return fail("not_found", said);
  if (status === 409) return fail("conflict", said);
  if (status >= 400 && status < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said}${maybe}`);
}

// `maybe` ends the message of a failure after which the send may still have happened.
export async function gmail(ctx: GmailCtx, method: string, path: string, body?: unknown, maybe = ""): Promise<any> {
  const conn = ctx.connections?.gmail;
  if (!conn?.accessToken) throw new Error("the gmail connection has no accessToken field");
  const base = (conn.apiBase ?? "https://gmail.googleapis.com").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Gmail did not answer in time${maybe}`);
    throw fail("upstream_unavailable", `Gmail did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300) return json;
  const said = String(json?.error?.message ?? `HTTP ${status}`).replaceAll(conn.accessToken, "***");
  throw refusal(status, String(json?.error?.errors?.[0]?.reason ?? ""), said, maybe);
}
