// twilio/send-sms@1: sends an SMS through Twilio's REST API (POST /2010-04-01/Accounts/<sid>/Messages.json).
// The account SID and auth token come only from the step's `twilio` connection. Twilio takes no idempotency key, so a
// step that has started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.

type Input = { to: string; from?: string; messagingServiceSid?: string; body: string };
type Ctx = {
  stepStarts?: number | null;
  connections?: { twilio?: { accountSid?: string; authToken?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; to: string; sid?: string; twilioStatus?: string };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.twilio;
  if (!conn?.accountSid || !conn.authToken) throw new Error("the twilio connection needs accountSid and authToken");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", to: input.to };

  const form = new URLSearchParams({ To: input.to, Body: input.body });
  if (input.from) form.set("From", input.from);
  if (input.messagingServiceSid) form.set("MessagingServiceSid", input.messagingServiceSid);
  const base = (conn.apiBase ?? "https://api.twilio.com").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/2010-04-01/Accounts/${encodeURIComponent(conn.accountSid)}/Messages.json`, {
      method: "POST",
      headers: { authorization: `Basic ${btoa(`${conn.accountSid}:${conn.authToken}`)}` },
      body: form, // fetch sets application/x-www-form-urlencoded
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    throw fail("twilio_unreachable", `Twilio did not answer (${e?.code ?? e?.name}); the message may have been sent`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300 && body?.sid) return { status: "sent", to: input.to, sid: body.sid, twilioStatus: body.status };
  const said = typeof body?.message === "string" ? `${body.message} (Twilio ${body.code})` : `HTTP ${status}`;
  if (status === 429 || body?.code === 20429) throw fail("twilio_rate_limited", said);
  if (status >= 400 && status < 500) throw fail("twilio_refused", said);
  throw fail("twilio_unreachable", `${said}; the message may have been sent`);
}
