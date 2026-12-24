// tiktok/send-event@1 (implements conversion/send@1): reports a conversion to TikTok from the server through Events
// API 2.0. Secrets come only from the step's `tiktok` connection; the token travels in the Access-Token header and
// never in an error. event_id = eventId: TikTok dedupes events with the same event_id (also against the pixel), so a
// replayed step simply sends again.
import { createHash } from "node:crypto";

type Input = {
  event: string;
  eventId: string;
  valueCents?: number;
  currency?: string;
  eventTime?: number;
  user?: { emailHash?: string; phoneHash?: string; ip?: string; userAgent?: string; email?: string; phone?: string; externalId?: string; ttp?: string };
  click?: { fbclid?: string; gclid?: string; ttclid?: string };
  eventSourceUrl?: string;
  testEventCode?: string;
};
type Conn = { pixelCode?: string; accessToken?: string; apiBase?: string; testEventCode?: string; timeoutMs?: number };
type Ctx = { connections?: { tiktok?: Conn } };
type Output = { accepted: boolean; provider: "tiktok"; eventName: string; requestId?: string };

const TIMEOUT_MS = 10_000;
// Common event names (conversion/send@1) onto TikTok's standard events; any other name is sent as given.
const EVENTS: Record<string, string> = {
  purchase: "CompletePayment", lead: "SubmitForm", sign_up: "CompleteRegistration", add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout", add_payment_info: "AddPaymentInfo", view_item: "ViewContent",
  search: "Search", subscribe: "Subscribe", contact: "Contact",
};
const HEX64 = /^[a-f0-9]{64}$/i;

// A workflow's ${request.body.x} reads as null when x is absent: null means "not given", here and in user/click.
const given = <T extends object>(o: T | null | undefined): T | undefined =>
  o ? (Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as T) : undefined;
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// A hash given as such (checked, lowercased), else the plain value normalised and hashed: TikTok's normal forms are
// email trimmed and lowercased, phone in E.164 (+ and digits).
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

function event(input: Input) {
  if (input.valueCents !== undefined && !input.currency) throw fail("invalid_input", "valueCents needs currency");
  const u = input.user ?? {};
  const user = given({
    email: hashed("email", u.emailHash, u.email, (s) => s.trim().toLowerCase()),
    phone: hashed("phone", u.phoneHash, u.phone, (s) => `+${s.replace(/\D/g, "")}`),
    external_id: u.externalId === undefined ? undefined : sha256(u.externalId.trim()),
    ttclid: input.click?.ttclid,
    ttp: u.ttp,
    ip: u.ip,
    user_agent: u.userAgent,
  });
  const properties =
    input.valueCents === undefined && !input.currency
      ? undefined
      : { ...(input.valueCents === undefined ? {} : { value: input.valueCents / 100 }), currency: input.currency };
  return {
    event: EVENTS[input.event] ?? input.event,
    event_time: input.eventTime ?? Math.floor(Date.now() / 1000),
    event_id: input.eventId,
    user,
    properties,
    page: input.eventSourceUrl ? { url: input.eventSourceUrl } : undefined,
  };
}

// TikTok Business API return codes onto the common codes.
function raise(status: number, code: number, said: string): never {
  const msg = `TikTok: ${said}${Number.isFinite(code) ? ` (code ${code})` : ""}`;
  if (status === 429 || code === 40100) throw fail("rate_limited", msg);
  if (status === 401 || (code >= 40101 && code <= 40199)) throw fail("unauthorized", msg);
  if (status === 403 || code === 40001) throw fail("forbidden", msg);
  if (status >= 500 || code >= 50000) throw fail("upstream_unavailable", msg);
  throw fail("invalid_input", msg);
}

export default async function execute(raw: Input, ctx: Ctx): Promise<Output> {
  const input = { ...given(raw)!, user: given(raw.user), click: given(raw.click) };
  const conn = ctx.connections?.tiktok;
  if (!conn?.accessToken || !conn.pixelCode) throw fail("unauthorized", "the tiktok connection needs pixelCode and accessToken");
  const data = event(input);
  const base = (conn.apiBase ?? "https://business-api.tiktok.com").replace(/\/+$/, "");
  const testEventCode = input.testEventCode ?? conn.testEventCode;
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/open_api/v1.3/event/track/`, {
      method: "POST",
      headers: { "content-type": "application/json", "access-token": conn.accessToken },
      body: JSON.stringify({ event_source: "web", event_source_id: conn.pixelCode, ...(testEventCode ? { test_event_code: testEventCode } : {}), data: [data] }),
      signal: AbortSignal.timeout(conn.timeoutMs ?? TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", "TikTok did not answer in time; sending again is safe (event_id dedupe)");
    throw fail("upstream_unavailable", `TikTok could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  const code = typeof body?.code === "number" ? body.code : NaN;
  if (status >= 200 && status < 300 && code === 0) {
    return { accepted: true, provider: "tiktok", eventName: data.event, ...(body.request_id ? { requestId: String(body.request_id) } : {}) };
  }
  const said = (typeof body?.message === "string" && body.message ? body.message : `HTTP ${status}`).split(conn.accessToken).join("***");
  if (status >= 200 && status < 300 && Number.isNaN(code)) throw fail("upstream_unavailable", `TikTok: an answer without a code (HTTP ${status})`);
  raise(status, code, said);
}
