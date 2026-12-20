// google-ads/upload-conversion@1 (implements conversion/send@1): uploads an offline click conversion to Google Ads
// (REST customers/{customerId}:uploadClickConversions, partialFailure true). Secrets come only from the step's
// `googleAds` connection: a fixed accessToken, or clientId + clientSecret + refreshToken traded at Google's token
// endpoint (cached per worker until a minute before it expires). No secret ever reaches an error message.
// Google refuses a second upload of the same click, conversion time and action (CLICK_CONVERSION_ALREADY_EXISTS):
// answered as accepted, status duplicate. That makes a resend safe only when the time is the same, so a replayed step
// without eventTime (its time would be "now" again) answers maybe_sent and sends nothing.
import { createHash } from "node:crypto";

type Input = {
  event: string;
  eventId: string;
  valueCents?: number;
  currency?: string;
  eventTime?: number;
  user?: { emailHash?: string; phoneHash?: string; ip?: string; userAgent?: string; email?: string; phone?: string };
  click?: { fbclid?: string; gclid?: string; ttclid?: string; gbraid?: string; wbraid?: string };
  conversionAction?: string;
  validateOnly?: boolean;
};
type Conn = {
  developerToken?: string;
  customerId?: string;
  loginCustomerId?: string;
  conversionAction?: string;
  accessToken?: string;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  apiVersion?: string;
  apiBase?: string;
  timeoutMs?: number;
};
type Ctx = { stepStarts?: number | null; connections?: { googleAds?: Conn } };
type Output = {
  accepted: boolean;
  provider: "google-ads";
  status: "sent" | "duplicate" | "validated" | "maybe_sent";
  conversionAction?: string;
  conversionDateTime?: string;
  jobId?: string;
};

const VERSION = "v26";
const TIMEOUT_MS = 10_000;
const HEX64 = /^[a-f0-9]{64}$/i;
const ACTION = /^customers\/\d+\/conversionActions\/\d+$/;
// conversionUploadError values (developers.google.com/google-ads/api/docs/conversions/troubleshooting) by meaning.
const DUPLICATE = new Set(["CLICK_CONVERSION_ALREADY_EXISTS"]);
const FORBIDDEN = new Set(["CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE", "CUSTOMER_NOT_ACCEPTED_CUSTOMER_DATA_TERMS", "CUSTOMER_NOT_ENABLED_ENHANCED_CONVERSIONS_FOR_LEADS"]);
const NOT_FOUND = new Set(["NO_CONVERSION_ACTION_FOUND"]);
const INVALID = new Set(["UNPARSEABLE_GCLID", "INVALID_USER_IDENTIFIER", "CONVERSION_PRECEDES_EVENT", "GBRAID_WBRAID_BOTH_SET", "VALUE_MUST_BE_UNSET", "INVALID_CONVERSION_ACTION_TYPE"]);

const given = <T extends object>(o: T | null | undefined): T | undefined =>
  o ? (Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as T) : undefined;
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const digits = (s: string) => s.replace(/\D/g, "");

// Google's normal forms: email lowercased, spaces removed, dots before @ dropped for gmail.com and googlemail.com;
// phone E.164 (+ and digits).
const normalEmail = (s: string) => {
  const e = s.replace(/\s+/g, "").toLowerCase();
  const [local, domain] = e.split("@");
  return domain === "gmail.com" || domain === "googlemail.com" ? `${local!.replace(/\./g, "")}@${domain}` : e;
};
function hashed(name: string, hash: string | undefined, plain: string | undefined, normalise: (s: string) => string) {
  if (hash !== undefined) {
    if (!HEX64.test(hash)) throw fail("invalid_input", `user.${name}Hash must be a SHA-256 hex digest`);
    return hash.toLowerCase();
  }
  if (plain === undefined) return undefined;
  const n = normalise(plain);
  if (!n || n === "+") throw fail("invalid_input", `user.${name} is empty once normalised`);
  return sha256(n);
}

// "yyyy-mm-dd hh:mm:ss+00:00", the form Google asks for, in UTC.
const dateTime = (unix: number) => `${new Date(unix * 1000).toISOString().slice(0, 19).replace("T", " ")}+00:00`;

function conversion(input: Input, action: string, time: number) {
  if (input.valueCents !== undefined && !input.currency) throw fail("invalid_input", "valueCents needs currency");
  const c = input.click ?? {};
  const click = c.gclid !== undefined ? { gclid: c.gclid } : c.gbraid !== undefined ? { gbraid: c.gbraid } : c.wbraid !== undefined ? { wbraid: c.wbraid } : null;
  if (!click) throw fail("invalid_input", "click.gclid (or gbraid / wbraid) is required: Google Ads matches the conversion to its ad click");
  const u = input.user ?? {};
  const email = hashed("email", u.emailHash, u.email, normalEmail);
  const phone = hashed("phone", u.phoneHash, u.phone, (s) => `+${digits(s)}`);
  const ids = [...(email ? [{ hashedEmail: email }] : []), ...(phone ? [{ hashedPhoneNumber: phone }] : [])];
  return given({
    ...click,
    conversionAction: action,
    conversionDateTime: dateTime(time),
    conversionValue: input.valueCents === undefined ? undefined : input.valueCents / 100,
    currencyCode: input.currency,
    orderId: input.eventId,
    userIdentifiers: ids.length ? ids : undefined,
  })!;
}

type Sent = { status: number; body: any } | { lost: "timeout" | "unreachable"; why: string };
async function send(url: string, init: RequestInit, timeoutMs: number): Promise<Sent> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, body };
  } catch (e: any) {
    return e?.name === "TimeoutError" ? { lost: "timeout", why: "no answer in time" } : { lost: "unreachable", why: String(e?.code ?? e?.name) };
  }
}

// Access tokens from a refresh token, per worker: concurrent steps share one until a minute before it expires.
const tokens = new Map<string, { token: string; until: number }>();

async function accessToken(conn: Conn, base: string | undefined, timeoutMs: number, scrub: (s: string) => string) {
  if (conn.accessToken) return { token: conn.accessToken, key: null };
  const url = base ? `${base}/token` : "https://oauth2.googleapis.com/token";
  const key = sha256(`${url}\n${conn.clientId}\n${conn.refreshToken}`);
  const hit = tokens.get(key);
  if (hit && hit.until > Date.now()) return { token: hit.token, key };
  const form = new URLSearchParams({ grant_type: "refresh_token", client_id: conn.clientId!, client_secret: conn.clientSecret!, refresh_token: conn.refreshToken! });
  const r = await send(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form }, timeoutMs);
  if ("lost" in r) {
    if (r.lost === "timeout") throw fail("timeout", "Google's token endpoint did not answer in time; nothing was uploaded");
    throw fail("upstream_unavailable", `Google's token endpoint could not be reached (${r.why}); nothing was uploaded`);
  }
  if (r.status === 200 && typeof r.body?.access_token === "string") {
    tokens.set(key, { token: r.body.access_token, until: Date.now() + (Number(r.body.expires_in ?? 3600) - 60) * 1000 });
    return { token: r.body.access_token as string, key };
  }
  const said = scrub([r.body?.error, r.body?.error_description].filter(Boolean).join(": ") || `HTTP ${r.status}`);
  if (r.status === 429) throw fail("rate_limited", `Google's token endpoint: ${said}`);
  if (r.status >= 500) throw fail("upstream_unavailable", `Google's token endpoint: ${said}`);
  throw fail("unauthorized", `Google refused the OAuth refresh token: ${said}`);
}

// The first GoogleAdsFailure error: its errorCode family (conversionUploadError, quotaError, ..), value and message.
function firstError(err: any) {
  const e = (err?.details ?? []).flatMap((d: any) => d?.errors ?? [])[0];
  const [family, value] = Object.entries(e?.errorCode ?? {})[0] ?? [];
  return { family: String(family ?? ""), value: String(value ?? ""), message: String(e?.message ?? err?.message ?? "") };
}

function raise(status: number, err: any, scrub: (s: string) => string): never {
  const { family, value, message } = firstError(err);
  const msg = scrub(`Google Ads: ${message || err?.status || `HTTP ${status}`}${value ? ` (${value})` : ""}`);
  if (status === 429 || family === "quotaError") throw fail(value === "RESOURCE_EXHAUSTED" ? "quota_exceeded" : "rate_limited", msg);
  if (status === 401 || family === "authenticationError") throw fail("unauthorized", msg);
  if (status === 403 || family === "authorizationError" || FORBIDDEN.has(value)) throw fail("forbidden", msg);
  if (status === 404 || NOT_FOUND.has(value)) throw fail("not_found", msg);
  if (status >= 500) throw fail("upstream_unavailable", msg);
  if (status >= 200 && status < 300 && family === "conversionUploadError" && !INVALID.has(value)) throw fail("provider_rejected", msg);
  throw fail("invalid_input", msg);
}

export default async function execute(raw: Input, ctx: Ctx): Promise<Output> {
  const input = { ...given(raw)!, user: given(raw.user), click: given(raw.click) };
  const conn = given(ctx.connections?.googleAds);
  const refresh = conn?.clientId && conn.clientSecret && conn.refreshToken;
  if (!conn?.developerToken || !conn.customerId || !(conn.accessToken || refresh))
    throw fail("unauthorized", "the googleAds connection needs developerToken, customerId, and accessToken or clientId + clientSecret + refreshToken");
  const action = input.conversionAction ?? conn.conversionAction;
  if (!action || !ACTION.test(action)) throw fail("invalid_input", "conversionAction (customers/<id>/conversionActions/<id>) is needed, in the input or the connection");
  const time = input.eventTime ?? Math.floor(Date.now() / 1000);
  const c = conversion(input, action, time);
  if (input.eventTime === undefined && !input.validateOnly && (ctx.stepStarts ?? 1) > 1) {
    return { accepted: false, provider: "google-ads", status: "maybe_sent" };
  }
  const secrets = [conn.developerToken, conn.accessToken, conn.clientSecret, conn.refreshToken].filter((s): s is string => !!s);
  const scrub = (s: string) => secrets.reduce((m, x) => m.split(x).join("***"), s);
  const base = conn.apiBase?.replace(/\/+$/, "");
  const timeoutMs = conn.timeoutMs ?? TIMEOUT_MS;
  const { token, key } = await accessToken(conn, base, timeoutMs, scrub);
  const headers: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${token}`, "developer-token": conn.developerToken };
  if (conn.loginCustomerId) headers["login-customer-id"] = digits(conn.loginCustomerId);
  const url = `${base ?? "https://googleads.googleapis.com"}/${conn.apiVersion ?? VERSION}/customers/${digits(conn.customerId)}:uploadClickConversions`;
  const body = { conversions: [c], partialFailure: true, ...(input.validateOnly ? { validateOnly: true } : {}) };
  const r = await send(url, { method: "POST", headers, body: JSON.stringify(body) }, timeoutMs);
  if ("lost" in r) {
    if (r.lost === "timeout") throw fail("timeout", "Google Ads did not answer in time; a resend with the same eventTime is answered as duplicate");
    throw fail("upstream_unavailable", `Google Ads could not be reached (${r.why})`);
  }
  if (r.status === 401 && key) tokens.delete(key);
  const done = { provider: "google-ads" as const, conversionAction: action, conversionDateTime: c.conversionDateTime };
  const jobId = r.body?.jobId === undefined ? {} : { jobId: String(r.body.jobId) };
  if (r.status >= 200 && r.status < 300 && r.body?.partialFailureError) {
    if (DUPLICATE.has(firstError(r.body.partialFailureError).value)) return { accepted: true, status: "duplicate", ...done, ...jobId };
    raise(r.status, r.body.partialFailureError, scrub);
  }
  if (r.status >= 200 && r.status < 300 && Object.keys(r.body?.results?.[0] ?? {}).length) {
    return { accepted: true, status: input.validateOnly ? "validated" : "sent", ...done, ...jobId };
  }
  if (r.status >= 200 && r.status < 300) throw fail("upstream_unavailable", "Google Ads answered without a result");
  raise(r.status, r.body?.error, scrub);
}
