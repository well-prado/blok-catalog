// brevo/send-email@1 (implements email/send@1): sends a transactional e-mail (POST /v3/smtp/email). ctx.stepKey goes
// as Brevo's idempotencyKey (in the message's `headers`), so a step retried within Brevo's 15 minutes sends once.
import { type Ctx, EMAIL, connection, fail, post } from "../lib/brevo.ts";

type Input = {
  to: string[];
  from: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  cc?: string[];
  bcc?: string[];
  headers?: Record<string, string>;
  attachments?: { filename: string; contentBase64: string }[];
  tags?: string[];
};
type Output = { id: string; provider: "brevo" };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];
const MAX_TOTAL_BASE64 = 7_000_000; // about 5 MB of attachments

// "Ana <ana@example.com>" or "ana@example.com" → {email, name?}
function address(raw: string, what: string): { email: string; name?: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^<>]+)>\s*$/.exec(raw);
  const email = (m ? m[2]! : raw).trim();
  if (!EMAIL.test(email)) throw fail("invalid_input", `${what} "${raw}" is not an e-mail address`);
  const name = m?.[1]?.trim();
  return name ? { email, name } : { email };
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  if (!input.to.length) throw fail("invalid_input", "to needs at least one address");
  if (input.html === undefined && input.text === undefined) throw fail("invalid_input", "give html, text or both");
  const files = input.attachments ?? [];
  if (files.reduce((n, a) => n + a.contentBase64.length, 0) > MAX_TOTAL_BASE64) throw fail("invalid_input", "attachments exceed 5 MB");
  for (const a of files) if (!/^[A-Za-z0-9+/]*={0,2}$/.test(a.contentBase64)) throw fail("invalid_input", `attachment "${a.filename}" is not base64`);

  const body: Record<string, unknown> = {
    sender: address(input.from, "from"),
    to: input.to.map((t) => address(t, "to")),
    subject: input.subject,
  };
  if (input.html !== undefined) body.htmlContent = input.html;
  if (input.text !== undefined) body.textContent = input.text;
  if (input.replyTo !== undefined) body.replyTo = address(input.replyTo, "replyTo");
  if (input.cc?.length) body.cc = input.cc.map((t) => address(t, "cc"));
  if (input.bcc?.length) body.bcc = input.bcc.map((t) => address(t, "bcc"));
  if (files.length) body.attachment = files.map((a) => ({ name: a.filename, content: a.contentBase64 }));
  if (input.tags?.length) body.tags = input.tags;
  if (input.headers || ctx.stepKey) body.headers = { ...input.headers, ...(ctx.stepKey && { idempotencyKey: ctx.stepKey }) };

  const r = await post(ctx, "/v3/smtp/email", body, ERRORS);
  const id = r.body?.messageId ?? r.body?.messageIds?.[0];
  if (typeof id !== "string") throw fail("upstream_unavailable", `Brevo answered HTTP ${r.status} without a messageId; the e-mail may have been sent`);
  return { id, provider: "brevo" };
}
