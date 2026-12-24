// The whatsapp-cloud nodes' one call to the Cloud API (POST /<phoneNumberId>/messages) and Graph's error answers
// mapped to the STANDARD.md common codes. No message carries the token.
export type Conn = { accessToken?: string; phoneNumberId?: string; apiBase?: string };

const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Graph codes Meta documents as throttling; they come with HTTP 400 as often as with 429.
const THROTTLED = new Set([4, 80007, 130429, 131048, 131056]);
const UNAUTHORIZED = new Set([102, 190]); // session or access token invalid or expired
const FORBIDDEN = new Set([3, 10, 131005]); // capability or permission missing (200-299 too)
// Meta's own business rules: a recipient it will not reach, a closed 24-hour window, an account restricted or unpaid.
const REJECTED = new Set([368, 130472, 131026, 131030, 131031, 131042, 131045, 131047, 131049, 131050, 131051]);
const NOT_FOUND = new Set([132001, 133010]); // a template or a phone number that does not exist
const TRANSIENT = new Set([1, 2, 131000, 131016, 133004]); // "unknown error", "service unavailable"

export function refusal(status: number, err: any, said: string, maybe: string) {
  const code = Number(err?.code) || 0;
  if (status === 429 || THROTTLED.has(code)) return fail("rate_limited", said);
  if (status >= 500 || TRANSIENT.has(code)) return fail("upstream_unavailable", `${said}${maybe}`);
  if (status === 401 || UNAUTHORIZED.has(code)) return fail("unauthorized", said);
  if (status === 403 || FORBIDDEN.has(code) || (code >= 200 && code <= 299)) return fail("forbidden", said);
  if (status === 404 || NOT_FOUND.has(code) || err?.error_subcode === 33) return fail("not_found", said);
  if (REJECTED.has(code)) return fail("provider_rejected", said);
  if (status === 409) return fail("conflict", said);
  return fail("invalid_input", said); // 100, 131008, 131009, 132000, … and any other 4xx
}

// `maybe` ends the message of a failure after which the send may still have happened.
export async function post(conn: Required<Conn>, payload: object, maybe = ""): Promise<any> {
  const base = (conn.apiBase ?? "https://graph.facebook.com/v27.0").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/${encodeURIComponent(conn.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `WhatsApp did not answer in time${maybe}`);
    throw fail("upstream_unavailable", `WhatsApp did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300 && body && !body.error) return body;
  const err = body?.error;
  // Graph can quote a token it could not parse back ("Malformed access token ..."): never pass it on.
  const said = ([err?.message, err?.error_data?.details].filter((s) => typeof s === "string").join(": ") || `HTTP ${status}`)
    .split(conn.accessToken)
    .join("[token]");
  throw refusal(status, err, said, maybe);
}

export function connection(ctx: { connections?: { whatsapp?: Conn } }): Required<Conn> {
  const conn = ctx.connections?.whatsapp;
  if (!conn?.accessToken || !conn.phoneNumberId) throw new Error("the whatsapp connection needs accessToken and phoneNumberId");
  return conn as Required<Conn>;
}
