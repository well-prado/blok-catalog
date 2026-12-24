// instagram/send-message@1: Answers a direct message within 24 hours of it, or writes once to who left a comment.
// Instagram takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { recipientId?: string; commentId?: string; text: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (!input.recipientId === !input.commentId) throw fail("invalid_input", "give recipientId or commentId, one of them");
  const recipient = input.recipientId ? { id: input.recipientId } : { comment_id: input.commentId };
  const { data } = await call(ctx, "POST", "/me/messages", { json: { recipient, message: { text: input.text } }, write: true });
  return { status: "sent", messageId: data.message_id };
}
