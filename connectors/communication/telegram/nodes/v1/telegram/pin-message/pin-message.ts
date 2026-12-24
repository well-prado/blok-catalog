// telegram/pin-message@1: Pins a message at the top of a chat, or takes the pin off.
import { call, type Ctx } from "../lib/client.ts";

type Input = { chatId: string; messageId: number; pinned?: boolean; silent?: boolean };
type Output = { pinned: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const pinned = input.pinned ?? true;
  await call(ctx, "POST", pinned ? "/pinChatMessage" : "/unpinChatMessage", {
    json: { chat_id: input.chatId, message_id: input.messageId, disable_notification: pinned ? input.silent : undefined },
  });
  return { pinned };
}
