// ga4/send-event@1 (implements conversion/send@1): sends an event to Google Analytics 4 from the server through the
// Measurement Protocol. Secrets come only from the step's `ga4` connection; the api_secret travels in the query string
// (as GA4 requires), so no error message ever carries the URL.
// The Measurement Protocol answers 2xx to anything it receives, a malformed event or a wrong api_secret included:
// accepted means received. `validate: true` sends to /debug/mp/collect, which records nothing and says what is wrong.
// GA4 drops a purchase whose transaction_id it has seen, so a purchase is sent on every attempt; any other event is
// sent only on a step's first start, and a replayed step answers maybe_sent.
import { createHash } from "node:crypto";

type Input = {
  event: string;
  eventId: string;
  valueCents?: number;
  currency?: string;
  eventTime?: number;
  user?: { emailHash?: string; phoneHash?: string; ip?: string; userAgent?: string; email?: string; phone?: string };
  click?: { fbclid?: string; gclid?: string; ttclid?: string };
  clientId?: string;
  userId?: string;
  validate?: boolean;
};
type Conn = { measurementId?: string; apiSecret?: string; apiBase?: string; timeoutMs?: number };
type Ctx = { stepStarts?: number | null; connections?: { ga4?: Conn } };
type Message = { fieldPath?: string; description?: string; validationCode?: string };
type Output = {
  accepted: boolean;
  provider: "ga4";
  status: "sent" | "validated" | "maybe_sent";
  eventName: string;
  validationMessages?: Message[];
};

const TIMEOUT_MS = 10_000;
// Common event names (conversion/send@1) onto GA4's recommended events; any other name is sent as given.
// (purchase, sign_up, add_to_cart, begin_checkout, add_payment_info, view_item and search already are GA4 names.)
const EVENTS: Record<string, string> = { lead: "generate_lead" };
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const RESERVED = /^(?:_|ga_|google_|firebase_)/i;
const HEX64 = /^[a-f0-9]{64}$/i;
const DEDUPED = new Set(["purchase", "refund"]); // GA4 drops a repeated transaction_id on these

const given = <T extends object>(o: T | null | undefined): T | undefined =>
  o ? (Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as T) : undefined;
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// GA4's normal forms (user-provided data): email lowercased, spaces removed, dots before @ dropped for gmail.com and
// googlemail.com; phone as E.164 (+ and digits).
const normalEmail = (s: string) => {
  const e = s.replace(/\s+/g, "").toLowerCase();
  const [local, domain] = e.split("@");
  return domain === "gmail.com" || domain === "googlemail.com" ? `${local!.replace(/\./g, "")}@${domain}` : e;
};
function hashed(name: string, hash: string | undefined, plain: string | undefined, normalise: (s: string) => string) {
  if (hash !== undefined) {
    if (!HEX64.test(hash)) throw fail("invalid_input", `user.${name}Hash must be a SHA-256 hex digest`);
    return [hash.toLowerCase()];
  }
  if (plain === undefined) return undefined;
  const n = normalise(plain);
  if (!n || n === "+") throw fail("invalid_input", `user.${name} is empty once normalised`);
  return [sha256(n)];
}

// Without the browser's client id the event cannot join its visit; a stable id from eventId keeps resends identical.
const derivedClientId = (eventId: string) => {
  const h = sha256(`ga4-client:${eventId}`);
  return `${parseInt(h.slice(0, 8), 16)}.${parseInt(h.slice(8, 16), 16)}`;
};

function payload(input: Input, name: string) {
  if (input.valueCents !== undefined && !input.currency) throw fail("invalid_input", "valueCents needs currency");
  const u = input.user ?? {};
  const user_data = given({
    sha256_email_address: hashed("email", u.emailHash, u.email, normalEmail),
    sha256_phone_number: hashed("phone", u.phoneHash, u.phone, (s) => `+${s.replace(/\D/g, "")}`),
  });
  const params = given({
    transaction_id: input.eventId,
    value: input.valueCents === undefined ? undefined : input.valueCents / 100,
    currency: input.currency,
  });
  return given({
    client_id: input.clientId ?? derivedClientId(input.eventId),
    user_id: input.userId,
    timestamp_micros: input.eventTime === undefined ? undefined : input.eventTime * 1_000_000,
    ip_override: u.ip,
    user_agent: u.userAgent,
    user_data: Object.keys(user_data ?? {}).length ? user_data : undefined,
    validation_behavior: input.validate ? "ENFORCE_RECOMMENDATIONS" : undefined,
    events: [{ name, params }],
  });
}

function raise(status: number): never {
  const msg = `GA4 Measurement Protocol answered HTTP ${status}`;
  if (status === 429) throw fail("rate_limited", msg);
  if (status === 401 || status === 403) throw fail("unauthorized", msg);
  if (status >= 500) throw fail("upstream_unavailable", msg);
  throw fail("invalid_input", msg);
}

export default async function execute(raw: Input, ctx: Ctx): Promise<Output> {
  const input = { ...given(raw)!, user: given(raw.user), click: given(raw.click) };
  const conn = ctx.connections?.ga4;
  if (!conn?.apiSecret || !conn.measurementId) throw fail("unauthorized", "the ga4 connection needs measurementId and apiSecret");
  const name = EVENTS[input.event] ?? input.event;
  if (!NAME.test(name) || RESERVED.test(name))
    throw fail("invalid_input", `GA4 drops the event name "${name}": letters, digits and _, starting with a letter, at most 40, no ga_/google_/firebase_ prefix`);
  const body = payload(input, name);
  if (!input.validate && !DEDUPED.has(name) && (ctx.stepStarts ?? 1) > 1) {
    return { accepted: false, provider: "ga4", status: "maybe_sent", eventName: name };
  }
  const base = (conn.apiBase ?? "https://www.google-analytics.com").replace(/\/+$/, "");
  const query = new URLSearchParams({ measurement_id: conn.measurementId, api_secret: conn.apiSecret });
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}${input.validate ? "/debug" : ""}/mp/collect?${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(conn.timeoutMs ?? TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", "GA4 did not answer in time");
    throw fail("upstream_unavailable", `GA4 could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})`);
  }
  if (status < 200 || status >= 300) raise(status);
  if (!input.validate) return { accepted: true, provider: "ga4", status: "sent", eventName: name };
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {}
  if (!Array.isArray(parsed?.validationMessages)) throw fail("upstream_unavailable", "GA4's debug endpoint answered without validationMessages");
  const validationMessages = parsed.validationMessages.map((m: any) =>
    given({ fieldPath: str(m?.fieldPath), description: str(m?.description), validationCode: str(m?.validationCode) })!,
  );
  return { accepted: validationMessages.length === 0, provider: "ga4", status: "validated", eventName: name, validationMessages };
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
