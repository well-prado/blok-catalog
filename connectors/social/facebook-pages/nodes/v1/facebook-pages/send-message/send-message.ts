// facebook-pages/send-message@1: Answers a person on Messenger, within 24 hours of what they wrote.
// Facebook takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { recipientId: string; text: string; quickReplies?: string[] };
type Output = { status: "sent" | "maybe_sent"; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const quick = input.quickReplies?.map((title) => ({ content_type: "text", title, payload: title }));
  const { data } = await call(ctx, "POST", "/me/messages", {
    json: { recipient: { id: input.recipientId }, messaging_type: "RESPONSE", message: { text: input.text, quick_replies: quick } }, write: true,
  });
  return { status: "sent", messageId: data.message_id };
}
