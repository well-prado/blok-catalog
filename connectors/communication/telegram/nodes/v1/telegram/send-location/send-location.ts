// telegram/send-location@1: Sends a point on the map.
// Telegram takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { chatId: string; latitude: number; longitude: number };
type Output = { status: "sent" | "maybe_sent"; messageId?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/sendLocation", { json: { chat_id: input.chatId, latitude: input.latitude, longitude: input.longitude }, write: true });
  return { status: "sent", messageId: data.result.message_id };
}
