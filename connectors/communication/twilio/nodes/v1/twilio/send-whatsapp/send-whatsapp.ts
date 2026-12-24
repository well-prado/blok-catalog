// twilio/send-whatsapp@1: Sends a WhatsApp message through Twilio: free text in the 24 hours after the person
// wrote, or an approved template.
// Twilio takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx, account } from "../lib/client.ts";

type Input = {
  to: string;
  from: string;
  text?: string;
  contentSid?: string;
  variables?: Record<string, unknown>;
  mediaUrl?: string;
};
type Output = { status: "sent" | "maybe_sent"; messageSid?: string; messageStatus?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if ((input.text === undefined && input.mediaUrl === undefined) === (input.contentSid === undefined)) throw fail("invalid_input", "give text (or mediaUrl), or contentSid");
  const { data } = await call(ctx, "POST", `${account(ctx)}/Messages.json`, {
    form: {
      To: `whatsapp:${input.to}`, From: `whatsapp:${input.from}`, Body: input.text, MediaUrl: input.mediaUrl, ContentSid: input.contentSid,
      ContentVariables: input.variables && JSON.stringify(input.variables),
    },
    write: true,
  });
  return { status: "sent", messageSid: data.sid, messageStatus: data.status };
}
