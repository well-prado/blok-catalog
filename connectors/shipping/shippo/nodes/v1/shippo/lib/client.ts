// The one place the shippo nodes talk HTTP to Shippo (Authorization: ShippoToken <token>). `call` never throws for an
// outside failure: it says whether Shippo answered, refused, was busy, never got the request, or may have acted;
// `raise` turns that into the contract's codes. Never put the token in an error message.

export type Conn = { apiToken?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; attempt?: number; stepStarts?: number | null; connections?: { shippo?: Conn } };
export type Res =
  | { kind: "ok"; status: number; body: any }
  | { kind: "refused"; status: number; body: any } // a 4xx other than 429: Shippo answered and did nothing
  | { kind: "busy"; retryAfter: string } // 429
  | { kind: "not_sent"; error: string } // the request never left (DNS, connection refused)
  | { kind: "lost"; timeout: boolean; error: string }; // may have acted: timeout, reset, 5xx, unreadable body

const TIMEOUT_MS = 30_000; // a synchronous label purchase waits for the carrier
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function shippo(ctx: Ctx) {
  const conn = ctx.connections?.shippo;
  if (!conn?.apiToken) throw new Error("the shippo connection has no apiToken field");
  const base = (conn.apiBase ?? "https://api.goshippo.com").replace(/\/+$/, "");
  const headers = { authorization: `ShippoToken ${conn.apiToken}`, accept: "application/json", "content-type": "application/json" };

  async function call(method: string, path: string, body?: unknown): Promise<Res> {
    let r: Response;
    let text: string;
    try {
      r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
      text = await r.text();
    } catch (e: any) {
      if (NEVER_LEFT.has(e?.code)) return { kind: "not_sent", error: String(e.code) };
      return { kind: "lost", timeout: e?.name === "TimeoutError", error: e?.name === "TimeoutError" ? "timeout" : String(e?.code ?? e?.name) };
    }
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      if (r.ok) return { kind: "lost", timeout: false, error: "unreadable body" };
    }
    if (r.ok) return { kind: "ok", status: r.status, body: data };
    if (r.status === 429) return { kind: "busy", retryAfter: r.headers.get("retry-after") ?? "?" };
    if (r.status < 500) return { kind: "refused", status: r.status, body: data };
    return { kind: "lost", timeout: false, error: `HTTP ${r.status}` };
  }

  return { call };
}

// Shippo says {detail}, or a field's list of messages ({"rate": ["This field is required."]}), or messages [{text}].
export function said(body: any): string {
  if (typeof body?.detail === "string") return body.detail;
  if (Array.isArray(body?.messages)) return body.messages.map((m: any) => [m?.source, m?.text].filter(Boolean).join(": ")).join("; ");
  if (body && typeof body === "object")
    return Object.entries(body).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") : String(v)}`).join("; ");
  return "";
}

export function raise(r: Res, note = ""): never {
  if (r.kind === "busy") throw fail("rate_limited", `Shippo answered 429 (retry after ${r.retryAfter} s)${note}`);
  if (r.kind === "not_sent") throw fail("upstream_unavailable", `Shippo could not be reached (${r.error}); nothing was sent${note}`);
  if (r.kind === "lost") throw fail(r.timeout ? "timeout" : "upstream_unavailable", `Shippo did not answer (${r.error})${note}`);
  if (r.kind === "ok") throw fail("upstream_unavailable", `Shippo answered without the expected fields${note}`);
  const text = said(r.body) || `HTTP ${r.status}`;
  if (r.status === 401) throw fail("unauthorized", `${text}${note}`);
  if (r.status === 403) throw fail("forbidden", `${text}${note}`);
  if (r.status === 404) throw fail("not_found", `${text}${note}`);
  if (r.status === 402) throw fail("quota_exceeded", `${text}${note}`);
  throw fail("invalid_input", `${text}${note}`);
}

// A decimal amount ("5.50") in integer hundredths of the currency, half up; undefined when it is not one.
export function toCents(v: unknown): number | undefined {
  const s = typeof v === "number" ? v.toFixed(3) : typeof v === "string" ? v.trim() : "";
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return undefined;
  const frac = (m[2] ?? "").padEnd(3, "0");
  return Number(m[1]) * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
}

// One rate as the nodes answer it.
export function toRate(r: any) {
  const out: { rateId: string; carrier: string; service: string; serviceToken: string; priceCents?: number; currency: string; deliveryDays?: number } = {
    rateId: String(r.object_id),
    carrier: String(r.provider ?? ""),
    service: String(r.servicelevel?.name ?? ""),
    serviceToken: String(r.servicelevel?.token ?? ""),
    currency: String(r.currency ?? ""),
  };
  const cents = toCents(r.amount);
  if (cents !== undefined) out.priceCents = cents;
  if (Number.isInteger(r.estimated_days)) out.deliveryDays = r.estimated_days;
  return out;
}

export const RATE_ID = /^[0-9a-f]{32}$/;
