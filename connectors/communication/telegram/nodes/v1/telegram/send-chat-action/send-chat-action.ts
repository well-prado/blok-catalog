// telegram/send-chat-action@1: Shows "typing..." or the like in a chat for 5 seconds, or until the bot's next
// message.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  chatId: string;
  action?: "typing" | "upload_photo" | "record_video" | "upload_video" | "record_voice" | "upload_voice" | "upload_document" | "choose_sticker" | "find_location";
};
type Output = { shown: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/sendChatAction", { json: { chat_id: input.chatId, action: input.action ?? "typing" } });
  return { shown: true };
}
