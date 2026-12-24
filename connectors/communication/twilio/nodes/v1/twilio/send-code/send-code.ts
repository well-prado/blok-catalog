// twilio/send-code@1: Sends a login code by SMS, WhatsApp, call or email with Twilio Verify, which makes it and
// remembers it.
// Twilio takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { serviceSid: string; to: string; channel?: "sms" | "whatsapp" | "call" | "email"; locale?: string };
type Output = { status: "sent" | "maybe_sent"; verificationSid?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", `/v2/Services/${encodeURIComponent(input.serviceSid)}/Verifications`, { form: { To: input.to, Channel: input.channel ?? "sms", Locale: input.locale }, write: true });
  return { status: "sent", verificationSid: data.sid };
}
