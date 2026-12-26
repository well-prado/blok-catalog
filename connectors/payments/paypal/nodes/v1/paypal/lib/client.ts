// The one place the paypal nodes talk HTTP to PayPal. An OAuth2 client_credentials token is asked once per connection
// and kept (module state shared by concurrent calls: one request in flight per connection) until a minute before it
// expires. Every write sends ctx.stepKey as PayPal-Request-Id, so a retried or replayed step gets the first answer back
// and never acts twice; that is why a timeout or a 5xx after a write is retryable here. A cached token PayPal refuses
// (401) is dropped and the request sent once more with a fresh one and the same PayPal-Request-Id.
// Never put a credential, a token or a request body in an error message.
import { createHash, randomUUID } from "node:crypto";

export type Conn = {
  clientId?: string;
  clientSecret?: string;
  webhookId?: string;
  sandbox?: boolean | string;
  apiBase?: string;
  timeoutMs?: number | string;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { paypal?: Conn } };

const LIVE = "https://api-m.paypal.com";
const SANDBOX = "https://api-m.sandbox.paypal.com";
const TIMEOUT_MS = 10_000;
const EXPIRY_MARGIN_MS = 60_000;
// 422 issues that say the order or capture is in a state that does not allow it; any other 422 is PayPal refusing.
const STATE_ISSUES = new Set([
  "ORDER_NOT_APPROVED",
  "ORDER_ALREADY_CAPTURED",
  "ORDER_ALREADY_AUTHORIZED",
  "ORDER_COMPLETED_OR_VOIDED",
  "ORDER_EXPIRED",
  "ORDER_CANNOT_BE_SAVED",
  "CAPTURE_FULLY_REFUNDED",
  "CAPTURE_STATUS_NOT_VALID",
  "REFUND_NOT_ALLOWED",
  "DUPLICATE_INVOICE_ID",
  "DUPLICATE_REQUEST_ID",
  "PREVIOUS_REQUEST_IN_PROGRESS",
]);

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export function baseUrl(conn: Conn) {
  if (conn.apiBase) return conn.apiBase.replace(/\/+$/, "");
  return conn.sandbox === true || conn.sandbox === "true" || conn.sandbox === "1" ? SANDBOX : LIVE;
}

// ctx.stepKey as PayPal-Request-Id; a key too long for a header becomes a fixed digest of it; outside a run, a fresh id.
export function requestId(stepKey: string | null | undefined) {
  if (!stepKey) return randomUUID();
  return stepKey.length <= 108 && /^[\x21-\x7e]+$/.test(stepKey) ? stepKey : `blok-${createHash("sha256").update(stepKey).digest("hex")}`;
}

// --- money: integer minor units (ISO 4217) <-> PayPal's decimal string, by string arithmetic, never floats.
const ISO_ZERO = new Set(["JPY"]); // ISO exponent 0 among PayPal's currencies
const WHOLE_ONLY = new Set(["HUF", "TWD"]); // ISO exponent 2, but PayPal takes no decimals

export function toValue(cents: number, currency: string): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw fail("invalid_input", "amountCents must be a whole number of minor units");
  if (ISO_ZERO.has(currency)) return String(cents);
  if (WHOLE_ONLY.has(currency)) {
    if (cents % 100 !== 0) throw fail("invalid_input", `PayPal takes no decimals in ${currency}: amountCents must be a multiple of 100`);
    return String(cents / 100);
  }
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

export function toCents(value: unknown, currency: unknown): number | null {
  if (typeof value !== "string" || typeof currency !== "string") return null;
  const m = /^(\d{1,15})(?:\.(\d{1,2}))?$/.exec(value);
  if (!m) return null;
  const [, whole, frac = ""] = m;
  if (ISO_ZERO.has(currency)) return frac && Number(frac) !== 0 ? null : Number(whole);
  const n = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(n) ? n : null;
}

export function currencyOf(input: string) {
  const c = input.toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) throw fail("invalid_input", "currency must be a three-letter ISO 4217 code");
  return c;
}

// --- transport
type Answer = { status: number; body: any };

function credentials(ctx: Ctx) {
  const conn = ctx.connections?.paypal;
  if (!conn?.clientId || !conn?.clientSecret) throw fail("unauthorized", "the paypal connection has no clientId or clientSecret field");
  const t = Number(conn.timeoutMs);
  return { conn, base: baseUrl(conn), timeoutMs: Number.isFinite(t) && t > 0 ? t : TIMEOUT_MS };
}

async function send(url: string, init: RequestInit, timeoutMs: number): Promise<Answer> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    text = await res.text();
  } catch (e: any) {
    // Never the error's own message: it can carry the URL.
    if (e?.name === "TimeoutError") throw fail("timeout", `PayPal did not answer within ${timeoutMs} ms`);
    throw fail("upstream_unavailable", `PayPal could not be reached or dropped the connection (${String(e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name)})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, body };
}

type Token = { token: string; expiresAt: number };
const tokens = new Map<string, Promise<Token>>();
export const clearTokenCache = () => tokens.clear();

async function askToken(base: string, conn: Conn, timeoutMs: number): Promise<Token> {
  const basic = Buffer.from(`${conn.clientId}:${conn.clientSecret}`).toString("base64");
  const r = await send(`${base}/v1/oauth2/token`, {
    method: "POST",
    headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: "grant_type=client_credentials",
  }, timeoutMs);
  if (r.status >= 200 && r.status < 300 && typeof r.body?.access_token === "string") {
    const ttl = Number(r.body.expires_in);
    return { token: r.body.access_token, expiresAt: Date.now() + (Number.isFinite(ttl) ? ttl * 1000 : 0) };
  }
  if (r.status === 401 || r.body?.error === "invalid_client") throw fail("unauthorized", "PayPal refused the client credentials (OAuth2 token)");
  return raise(r, "the OAuth2 token");
}

// The connection's token, and whether it came from the cache (only a cached one is worth asking again after a 401).
async function token(ctx: Ctx, fresh: boolean): Promise<{ token: string; cached: boolean }> {
  const { conn, base, timeoutMs } = credentials(ctx);
  const key = `${base}\n${conn.clientId}\n${createHash("sha256").update(String(conn.clientSecret)).digest("hex")}`;
  let p = tokens.get(key);
  if (p && !fresh) {
    const t = await p.catch(() => null);
    if (t && t.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return { token: t.token, cached: true };
    if (tokens.get(key) !== p) return token(ctx, false); // another call already replaced it
  }
  p = askToken(base, conn, timeoutMs);
  tokens.set(key, p);
  try {
    return { token: (await p).token, cached: false };
  } catch (e) {
    if (tokens.get(key) === p) tokens.delete(key);
    throw e;
  }
}

// A PayPal API call. `requestId` is sent as PayPal-Request-Id; `rawBody` is sent as is (already JSON).
export async function call(ctx: Ctx, path: string, opts: { method?: "GET" | "PATCH" | "DELETE"; body?: unknown; rawBody?: string; requestId?: string; what: string }): Promise<any> {
  const { base, timeoutMs } = credentials(ctx);
  let cached = false;
  const attempt = async (fresh: boolean) => {
    const t = await token(ctx, fresh);
    cached = t.cached;
    const headers: Record<string, string> = {
      authorization: `Bearer ${t.token}`,
      "content-type": "application/json",
      accept: "application/json",
      prefer: "return=representation",
    };
    if (opts.requestId) headers["paypal-request-id"] = opts.requestId;
    const body = opts.rawBody ?? JSON.stringify(opts.body ?? {});
    return send(base + path, opts.method === "GET" || opts.method === "DELETE" ? { method: opts.method, headers } : { method: opts.method ?? "POST", headers, body }, timeoutMs);
  };
  let r = await attempt(false);
  if (r.status === 401 && cached) r = await attempt(true); // the cached token may have expired or been revoked
  if (r.status >= 200 && r.status < 300) {
    if (r.body && typeof r.body === "object") return r.body;
    if (r.status === 204 && opts.method === "DELETE") return null;
    throw fail("upstream_unavailable", `PayPal answered HTTP ${r.status} to ${opts.what} without a readable body; retry the step (the same PayPal-Request-Id reads its answer)`);
  }
  return raise(r, opts.what);
}

// A failed answer as one of the contract's codes, in PayPal's words (name, issue, description).
export function raise(r: Answer, what: string): never {
  const b = r.body ?? {};
  const issue = typeof b.details?.[0]?.issue === "string" ? b.details[0].issue : "";
  const detail = typeof b.details?.[0]?.description === "string" ? b.details[0].description : typeof b.message === "string" ? b.message : "";
  const said = [`PayPal answered HTTP ${r.status} to ${what}`, [b.name, issue].filter((x) => typeof x === "string" && x).join("/"), detail].filter(Boolean).join(": ");
  if (r.status === 401) throw fail("unauthorized", `PayPal refused the access token (HTTP 401) to ${what}`);
  if (r.status === 403) throw fail("forbidden", said);
  if (r.status === 404) throw fail("not_found", said);
  if (r.status === 409) throw fail("conflict", said);
  if (r.status === 422) throw fail(STATE_ISSUES.has(issue) ? "conflict" : "provider_rejected", said);
  if (r.status === 429) throw fail("rate_limited", said);
  if (r.status >= 500) throw fail("upstream_unavailable", `${said}; retry the step (the same PayPal-Request-Id reads its answer)`);
  if (r.status >= 400) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said}: an answer PayPal does not document`);
}

// The approve link of an order: `approve` (no payment_source) or `payer-action` (payment_source.paypal).
export function approveLink(order: any): string | null {
  const links = Array.isArray(order?.links) ? order.links : [];
  const l = links.find((x: any) => x?.rel === "approve") ?? links.find((x: any) => x?.rel === "payer-action");
  return typeof l?.href === "string" ? l.href : null;
}
