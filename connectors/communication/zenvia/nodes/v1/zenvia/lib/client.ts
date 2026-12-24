// What zenvia/send-sms@1 and zenvia/send-whatsapp@1 share: the connection check, the send to Zenvia API v2
// (POST <apiBase>/channels/<channel>/messages, X-API-TOKEN header) and the mapping of its answers to the catalog's
// common error codes. Zenvia takes no idempotency key, so the nodes send only when ctx.stepStarts is 1 (or null).

export type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { zenvia?: { token?: string; apiBase?: string } };
};
export type Output = { status: "sent" | "maybe_sent"; provider: "zenvia"; to: string; id: string; timestamp?: string };

// A step that has started before sends nothing: Zenvia gave no message id, so id is the step key (a uuid outside a run).
export const maybeSent = (ctx: Ctx, to: string): Output => ({ status: "maybe_sent", provider: "zenvia", to, id: ctx.stepKey ?? crypto.randomUUID() });

const TIMEOUT_MS = 10_000;
const E164 = /^\+[1-9]\d{6,14}$/;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// The connection and the numbers, checked before anything is sent.
export function prepare(ctx: Ctx, to: string, sender: string | undefined) {
  const conn = ctx.connections?.zenvia;
  if (!conn?.token) throw fail("unauthorized", "the zenvia connection has no token field");
  if (!E164.test(to)) throw fail("invalid_input", "to must be a phone number in E.164, e.g. +5511999990000");
  if (!sender) throw fail("invalid_input", "Zenvia needs sender: the sender id (SMS) or WhatsApp number of the account");
  return { token: conn.token, base: (conn.apiBase ?? "https://api.zenvia.com/v2").replace(/\/+$/, "") };
}

// Zenvia wants the digits alone: 5511999990000. An SMS sender id (a keyword) is kept as it is.
export const digits = (n: string) => (E164.test(n) ? n.slice(1) : n);

// A fetch that did not get an answer: a timeout, or no connection at all. Either way the message may have gone out.
export function networkError(e: any) {
  if (e?.name === "TimeoutError") return fail("timeout", "Zenvia did not answer in time; the message may have been sent");
  return fail("upstream_unavailable", `Zenvia did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); the message may have been sent`);
}

export function statusError(status: number, body: any) {
  const details = Array.isArray(body?.details)
    ? body.details.map((d: any) => [d?.path, d?.message].filter(Boolean).join(" ")).filter(Boolean).join("; ")
    : "";
  const said =
    (typeof body?.message === "string" ? `${body.message}${body.code ? ` (${body.code})` : ""}` : `HTTP ${status}`) +
    (details ? `: ${details}` : "");
  if (status === 400 || status === 422) return fail("invalid_input", said);
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404) return fail("not_found", said);
  if (status === 409) return fail("conflict", said);
  if (status === 429) return fail("rate_limited", said);
  if (status >= 400 && status < 500) return fail("provider_rejected", said);
  return fail("upstream_unavailable", `${said}; the message may have been sent`);
}

export async function send(
  conn: { token: string; base: string },
  channel: "sms" | "whatsapp",
  payload: { from: string; to: string; contents: object[] },
  to: string,
): Promise<Output> {
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${conn.base}/channels/${channel}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-token": conn.token },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e) {
    throw networkError(e);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300 && typeof body?.id === "string") {
    const out: Output = { status: "sent", provider: "zenvia", to, id: body.id };
    if (typeof body.timestamp === "string") out.timestamp = body.timestamp;
    return out;
  }
  if (status >= 200 && status < 300) throw fail("upstream_unavailable", `Zenvia answered ${status} without a message id; the message may have been sent`);
  throw statusError(status, body);
}
