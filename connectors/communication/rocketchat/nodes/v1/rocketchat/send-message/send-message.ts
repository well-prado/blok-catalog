// rocketchat/send-message@1: Posts a message to a channel, a user or a room.
// Rocket.Chat takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  channel: string;
  text: string;
  alias?: string;
  emoji?: string;
  threadId?: string;
  attachments?: Record<string, unknown>[];
};
type Output = { status: "sent" | "maybe_sent"; id?: string; roomId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/api/v1/chat.postMessage", {
    json: { channel: input.channel, text: input.text, alias: input.alias, emoji: input.emoji, tmid: input.threadId, attachments: input.attachments }, write: true,
  });
  return { status: "sent", id: data.message._id, roomId: data.message.rid };
}
