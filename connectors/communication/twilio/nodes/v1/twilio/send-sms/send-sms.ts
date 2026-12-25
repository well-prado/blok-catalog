// twilio/send-sms@1: sends an SMS through Twilio's REST API (POST /2010-04-01/Accounts/<sid>/Messages.json).
// The account SID and auth token come only from the step's `twilio` connection. Twilio takes no idempotency key, so a
// step that has started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.

type Input = { to: string; from?: string; messagingServiceSid?: string; body?: string; text?: string; sender?: string };
type Ctx = {
  stepStarts?: number | null;
  connections?: { twilio?: { accountSid?: string; authToken?: string; apiKeySid?: string; apiKeySecret?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; to: string; sid?: string; twilioStatus?: string; id: string; provider: "twilio" };

const TIMEOUT_MS = 10_000;
const MAYBE = "; the message may have been sent";
// Twilio's codes for a recipient or route it will not deliver to (its business rule, not a malformed request).
const REJECTED = new Set([21610, 21611, 21612, 21614, 21635, 30003, 30004, 30005, 30006, 30007, 30008]);
// The account may not send this: a trial account to an unverified number, a region not enabled, a suspended account.
const FORBIDDEN = new Set([20005, 20008, 21408, 21608]);

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Twilio's {status, code} to the STANDARD.md common codes.
function refusal(status: number, code: number, said: string) {
  if (status === 429 || code === 20429) return fail("rate_limited", said);
  if (status === 401 || code === 20003) return fail("unauthorized", said);
  if (status === 403 || FORBIDDEN.has(code)) return fail("forbidden", said);
  if (status === 404 || code === 20404) return fail("not_found", said);
  if (REJECTED.has(code)) return fail("provider_rejected", said);
  if (status === 409) return fail("conflict", said);
  if (status >= 400 && status < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said}${MAYBE}`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.twilio;
  const [user, password] = conn?.apiKeySid ? [conn.apiKeySid, conn.apiKeySecret] : [conn?.accountSid, conn?.authToken];
  if (!conn?.accountSid || !password) throw new Error("the twilio connection needs accountSid and authToken, or apiKeySid and apiKeySecret");
  // text and sender: sms/send@1's names for body and from (Twilio's own names win when both are given).
  const message = input.body ?? input.text;
  const from = input.from ?? input.sender;
  if (!input.to?.trim()) throw fail("invalid_input", "to is empty");
  if (!message) throw fail("invalid_input", "give body (or text)");
  if (!from && !input.messagingServiceSid) throw fail("invalid_input", "give from (or sender) or messagingServiceSid");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", to: input.to, id: "", provider: "twilio" };

  const form = new URLSearchParams({ To: input.to, Body: message });
  if (from) form.set("From", from);
  if (input.messagingServiceSid) form.set("MessagingServiceSid", input.messagingServiceSid);
  const base = (conn.apiBase ?? "https://api.twilio.com").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/2010-04-01/Accounts/${encodeURIComponent(conn.accountSid)}/Messages.json`, {
      method: "POST",
      headers: { authorization: `Basic ${btoa(`${user}:${password}`)}` },
      body: form, // fetch sets application/x-www-form-urlencoded
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Twilio did not answer in time${MAYBE}`);
    throw fail("upstream_unavailable", `Twilio did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${MAYBE}`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300 && body?.sid) {
    return { status: "sent", to: input.to, sid: body.sid, twilioStatus: body.status, id: body.sid, provider: "twilio" };
  }
  const said = typeof body?.message === "string" ? `${body.message} (Twilio ${body.code})` : `HTTP ${status}`;
  throw refusal(status, Number(body?.code) || 0, said);
}
