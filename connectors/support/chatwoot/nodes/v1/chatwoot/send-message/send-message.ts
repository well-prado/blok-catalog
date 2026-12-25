// chatwoot/send-message@1: Answers in a conversation, or leaves a note for the team.
// Chatwoot takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { conversationId: number; text: string; private?: boolean; kind?: "outgoing" | "incoming" };
type Output = { status: "sent" | "maybe_sent"; messageId?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", `/conversations/${input.conversationId}/messages`, { json: { content: input.text, private: input.private, message_type: input.kind }, write: true });
  return { status: "sent", messageId: data.id };
}
