// The gmail nodes' one call to the Gmail API: the bearer token from the step's `gmail` connection, a timeout, and
// Google's error answers mapped to the codes the contracts declare. No message carries the token.
export type GmailCtx = {
  stepStarts?: number | null;
  connections?: { gmail?: { accessToken?: string; apiBase?: string } };
};

const TIMEOUT_MS = 30_000;
const RATE_LIMITED = new Set(["rateLimitExceeded", "userRateLimitExceeded"]); // Gmail says these with a 403 too

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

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
    throw fail("gmail_unreachable", `Gmail did not answer (${e?.code ?? e?.name})${maybe}`);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300) return json;
  const said = String(json?.error?.message ?? `HTTP ${status}`).replaceAll(conn.accessToken, "***");
  if (status === 401) throw fail("gmail_unauthorized", said); // expired or revoked: refresh it and retry
  if (status === 429 || (status === 403 && RATE_LIMITED.has(json?.error?.errors?.[0]?.reason))) throw fail("gmail_rate_limited", said);
  if (status === 404) throw fail("gmail_not_found", said);
  if (status >= 400 && status < 500) throw fail("gmail_refused", said);
  throw fail("gmail_unreachable", `${said}${maybe}`);
}
