// The docusign nodes' one call to the DocuSign eSignature REST API v2.1, under /restapi/v2.1/accounts/{accountId}: the
// OAuth access token as a bearer token from the step's `docusign` connection, a timeout, and DocuSign's error answers
// ({errorCode, message}) mapped to the catalog's common codes. No message carries the token.
export type DocusignCtx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { docusign?: { accessToken?: string; accountId?: string; apiBase?: string } };
};

// Tests lower the timeout; nothing else changes it.
export const limits = { timeoutMs: 15_000 };
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const FORBIDDEN = new Set(["USER_DOES_NOT_BELONG_TO_SPECIFIED_ACCOUNT", "ACCOUNT_LACKS_PERMISSIONS", "USER_LACKS_PERMISSIONS"]);
const NOT_FOUND = new Set(["ENVELOPE_DOES_NOT_EXIST", "INVALID_ENVELOPE_ID"]);
const RATE = new Set(["HOURLY_APIINVOCATION_LIMIT_EXCEEDED", "BURST_APIINVOCATION_LIMIT_EXCEEDED"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export type Status = "draft" | "sent" | "signed" | "declined" | "canceled" | "expired";
// DocuSign's envelope statuses. voided is told apart by its voidedReason (DocuSign voids an expired envelope).
export function common(providerStatus: string, voidedReason?: string): Status {
  switch (providerStatus) {
    case "created":
      return "draft";
    case "completed":
    case "signed":
      return "signed";
    case "declined":
      return "declined";
    case "voided":
      return /expir/i.test(voidedReason ?? "") ? "expired" : "canceled";
    case "deleted":
      return "canceled";
    case "timedout":
      return "expired";
    default:
      return "sent"; // sent, delivered, correct, authoritativecopy: still out for signature
  }
}

export function account(ctx: DocusignCtx): { accessToken: string; accountId: string } {
  const c = ctx.connections?.docusign;
  if (!c?.accessToken) throw new Error("the docusign connection has no accessToken field");
  if (!c.accountId) throw new Error("the docusign connection has no accountId field");
  return { accessToken: c.accessToken, accountId: c.accountId };
}

export async function docusign(ctx: DocusignCtx, method: string, path: string, send: { body?: unknown; maybe?: string } = {}): Promise<any> {
  const { accessToken, accountId } = account(ctx);
  const base = (ctx.connections?.docusign?.apiBase ?? "https://demo.docusign.net").replace(/\/+$/, "");
  const maybe = send.maybe ?? "";
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/restapi/v2.1/accounts/${encodeURIComponent(accountId)}${path}`, {
      method,
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json", ...(send.body === undefined ? {} : { "content-type": "application/json" }) },
      body: send.body === undefined ? undefined : JSON.stringify(send.body),
      signal: AbortSignal.timeout(limits.timeoutMs),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `DocuSign did not answer in ${limits.timeoutMs / 1000} s${maybe}`);
    if (NEVER_LEFT.has(e?.code)) throw fail("upstream_unavailable", `DocuSign could not be reached (${e.code}); nothing was sent`);
    throw fail("upstream_unavailable", `DocuSign did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (res.ok) return body;
  const code = String(body?.errorCode ?? "");
  const said = `${String(body?.message ?? `HTTP ${res.status}`)}${code ? ` (${code})` : ""}`.replaceAll(accessToken, "***");
  const s = res.status;
  if (s === 401) throw fail("unauthorized", said);
  if (s === 429 || RATE.has(code)) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s === 403 || FORBIDDEN.has(code)) throw fail("forbidden", said);
  if (s === 404 || NOT_FOUND.has(code)) throw fail("not_found", said);
  if (s >= 400 && s < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${s})${maybe}`);
}
