// meta-capi/send-event@1 (implements conversion/send@1): reports a conversion to Meta from the server through the
// Conversions API. Secrets come only from the step's `metaCapi` connection; the access token travels in the JSON body,
// never in the URL, and never in an error. event_id = eventId: Meta counts an event_name + event_id pair once within
// 48 hours (also against the browser pixel), so a replayed step simply sends again.
import { createHash } from "node:crypto";

type Input = {
  event: string;
  eventId: string;
  valueCents?: number;
  currency?: string;
  eventTime?: number;
  user?: { emailHash?: string; phoneHash?: string; ip?: string; userAgent?: string; email?: string; phone?: string; externalId?: string };
  click?: { fbclid?: string; gclid?: string; ttclid?: string; fbc?: string; fbp?: string };
  eventSourceUrl?: string;
  actionSource?: string;
  testEventCode?: string;
};
type Conn = { pixelId?: string; accessToken?: string; apiVersion?: string; apiBase?: string; testEventCode?: string; timeoutMs?: number };
type Ctx = { connections?: { metaCapi?: Conn } };
type Output = { accepted: boolean; provider: "meta"; eventName: string; eventsReceived?: number; fbtraceId?: string };

const VERSION = "v26.0";
const TIMEOUT_MS = 10_000;
// Common event names (conversion/send@1) onto Meta's standard events; any other name is sent as given.
const EVENTS: Record<string, string> = {
  purchase: "Purchase", lead: "Lead", sign_up: "CompleteRegistration", add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout", add_payment_info: "AddPaymentInfo", view_item: "ViewContent",
  search: "Search", subscribe: "Subscribe", contact: "Contact",
};
const HEX64 = /^[a-f0-9]{64}$/i;

// A workflow's ${request.body.x} reads as null when x is absent: null means "not given", here and in user/click.
const given = <T extends object>(o: T | null | undefined): T | undefined =>
  o ? (Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as T) : undefined;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// A hash given as such (checked, lowercased), else the plain value normalised and hashed; Meta's normal forms:
// email trimmed and lowercased, phone digits only with country code and no leading zeros.
function hashed(name: string, hash: string | undefined, plain: string | undefined, normalise: (s: string) => string) {
  if (hash !== undefined) {
    if (!HEX64.test(hash)) throw fail("invalid_input", `user.${name}Hash must be a SHA-256 hex digest`);
    return [hash.toLowerCase()];
  }
  if (plain === undefined) return undefined;
  const n = normalise(plain);
  if (!n) throw fail("invalid_input", `user.${name} is empty once normalised`);
  return [sha256(n)];
}

function event(input: Input) {
  if (input.valueCents !== undefined && !input.currency) throw fail("invalid_input", "valueCents needs currency");
  const u = input.user ?? {};
  const time = input.eventTime ?? Math.floor(Date.now() / 1000);
  const fbc = input.click?.fbc ?? (input.click?.fbclid ? `fb.1.${time * 1000}.${input.click.fbclid}` : undefined);
  const user_data = Object.fromEntries(
    Object.entries({
      em: hashed("email", u.emailHash, u.email, (s) => s.trim().toLowerCase()),
      ph: hashed("phone", u.phoneHash, u.phone, (s) => s.replace(/\D/g, "").replace(/^0+/, "")),
      external_id: u.externalId === undefined ? undefined : [sha256(u.externalId.trim())],
      client_ip_address: u.ip,
      client_user_agent: u.userAgent,
      fbc,
      fbp: input.click?.fbp,
    }).filter(([, v]) => v !== undefined),
  );
  const custom_data =
    input.valueCents === undefined && !input.currency
      ? undefined
      : { ...(input.valueCents === undefined ? {} : { value: input.valueCents / 100 }), currency: input.currency };
  return {
    event_name: EVENTS[input.event] ?? input.event,
    event_time: time,
    event_id: input.eventId,
    action_source: input.actionSource ?? "website",
    event_source_url: input.eventSourceUrl,
    user_data,
    custom_data,
  };
}

// Graph API error codes onto the common codes (developers.facebook.com/docs/graph-api/guides/error-handling).
function raise(status: number, err: any, token: string): never {
  const code = Number(err?.code);
  const said = [err?.message, err?.error_user_msg].filter((s) => typeof s === "string" && s).join(": ") || `HTTP ${status}`;
  const msg = `Meta: ${said.split(token).join("***")}${Number.isFinite(code) ? ` (code ${code}${err?.error_subcode ? `/${err.error_subcode}` : ""})` : ""}`;
  if (status === 429 || [4, 17, 32, 613, 80004].includes(code)) throw fail("rate_limited", msg);
  if (status === 401 || code === 190 || code === 102) throw fail("unauthorized", msg);
  if (status === 403 || code === 10 || (code >= 200 && code <= 299)) throw fail("forbidden", msg);
  if (status === 404 || (code === 100 && Number(err?.error_subcode) === 33)) throw fail("not_found", msg);
  if (status >= 500 || code === 1 || code === 2 || err?.is_transient === true) throw fail("upstream_unavailable", msg);
  throw fail("invalid_input", msg);
}

export default async function execute(raw: Input, ctx: Ctx): Promise<Output> {
  const input = { ...given(raw)!, user: given(raw.user), click: given(raw.click) };
  const conn = ctx.connections?.metaCapi;
  if (!conn?.accessToken || !conn.pixelId) throw fail("unauthorized", "the metaCapi connection needs pixelId and accessToken");
  const data = event(input);
  const base = (conn.apiBase ?? "https://graph.facebook.com").replace(/\/+$/, "");
  const url = `${base}/${conn.apiVersion ?? VERSION}/${encodeURIComponent(conn.pixelId)}/events`;
  const testEventCode = input.testEventCode ?? conn.testEventCode;
  let status: number;
  let text: string;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: [data], access_token: conn.accessToken, ...(testEventCode ? { test_event_code: testEventCode } : {}) }),
      signal: AbortSignal.timeout(conn.timeoutMs ?? TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", "Meta did not answer in time; sending again is safe (event_id dedupe)");
    throw fail("upstream_unavailable", `Meta could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {}
  if (status >= 200 && status < 300 && body && typeof body.events_received === "number") {
    return { accepted: body.events_received > 0, provider: "meta", eventName: data.event_name, eventsReceived: body.events_received, fbtraceId: body.fbtrace_id };
  }
  if (status >= 200 && status < 300) throw fail("upstream_unavailable", "Meta answered without events_received");
  raise(status, body?.error, conn.accessToken);
}
