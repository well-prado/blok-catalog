// resend/send-email@1: sends an email through the Resend API (POST /emails).
// The API key comes only from the step's `resend` connection. ctx.stepKey travels as Resend's Idempotency-Key, so a
// replayed step (a crash or timeout after the send) gets the first send's id back and no second email goes out.

type Input = { from: string; to: string | string[]; subject: string; html?: string; text?: string; replyTo?: string };
type Ctx = {
  stepKey?: string | null;
  connections?: { resend?: { apiKey?: string; apiBase?: string } };
};
type Output = { id: string };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.resend;
  if (!conn?.apiKey) throw new Error("the resend connection has no apiKey field");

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
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    throw fail("resend_unreachable", `Resend did not answer (${e?.code ?? e?.name}); retrying the step sends at most once`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status === 200 && typeof body?.id === "string") return { id: body.id };
  const said = typeof body?.message === "string" ? `${body.name}: ${body.message}` : `HTTP ${status}`;
  if (status === 429) throw fail("resend_rate_limited", said);
  if (status >= 400 && status < 500) throw fail("resend_refused", said);
  throw fail("resend_unreachable", said);
}
