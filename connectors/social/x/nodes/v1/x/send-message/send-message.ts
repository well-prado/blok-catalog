// x/send-message@1: Sends a person a direct message.
// X takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { userId: string; text: string };
type Output = { status: "sent" | "maybe_sent"; conversationId?: string; eventId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", `/2/dm_conversations/with/${input.userId}/messages`, { json: { text: input.text }, write: true });
  return { status: "sent", conversationId: data.data.dm_conversation_id, eventId: data.data.dm_event_id };
}
