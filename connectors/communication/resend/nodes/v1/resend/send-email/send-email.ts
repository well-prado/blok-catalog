// resend/send-email@1: sends an email through the Resend API (POST /emails).
// The API key comes only from the step's `resend` connection. ctx.stepKey travels as Resend's Idempotency-Key, so a
// replayed step (a crash or timeout after the send) gets the first send's id back and no second email goes out.

type Input = {
  from: string;
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  cc?: string[];
  bcc?: string[];
  attachments?: { filename: string; contentBase64: string; contentType?: string; contentId?: string }[];
  headers?: Record<string, string>;
};
type Ctx = {
  stepKey?: string | null;
  connections?: { resend?: { apiKey?: string; apiBase?: string } };
};
type Output = { id: string; provider: "resend" };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Resend's {statusCode, name} to the STANDARD.md common codes.
function refusal(status: number, name: string, said: string) {
  if (name === "daily_quota_exceeded" || name === "monthly_quota_exceeded") return fail("quota_exceeded", said);
  if (status === 429) return fail("rate_limited", said);
  if (status === 401 || name === "missing_api_key" || name === "invalid_api_key" || /API key is invalid/.test(said)) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 409) return fail("conflict", said);
  if (status >= 400 && status < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", said);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.resend;
  if (!conn?.apiKey) throw new Error("the resend connection has no apiKey field");
  if (input.html === undefined && input.text === undefined) throw fail("invalid_input", "give html, text or both");

  const base = (conn.apiBase ?? "https://api.resend.com").replace(/\/+$/, "");
  const headers: Record<string, string> = { authorization: `Bearer ${conn.apiKey}`, "content-type": "application/json" };
  if (ctx.stepKey) headers["idempotency-key"] = ctx.stepKey;
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/emails`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: input.from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
        reply_to: input.replyTo,
        cc: input.cc,
        bcc: input.bcc,
        headers: input.headers,
        attachments: input.attachments?.map((a) => ({ filename: a.filename, content: a.contentBase64, content_type: a.contentType, content_id: a.contentId })),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", "Resend did not answer in time; retrying the step sends at most once");
    throw fail("upstream_unavailable", `Resend did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); retrying the step sends at most once`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status === 200 && typeof body?.id === "string") return { id: body.id, provider: "resend" };
  const name = typeof body?.name === "string" ? body.name : "";
  const said = typeof body?.message === "string" ? `${name}: ${body.message}` : `HTTP ${status}`;
  throw refusal(status, name, said);
}
