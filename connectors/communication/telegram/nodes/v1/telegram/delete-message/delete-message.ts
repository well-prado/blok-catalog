// telegram/delete-message@1: Deletes a message. Telegram lets a bot delete within 48 hours, more in groups it
// runs.
import { call, type Ctx } from "../lib/client.ts";

type Input = { chatId: string; messageId: number };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "POST", "/deleteMessage", { json: { chat_id: input.chatId, message_id: input.messageId } });
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found" && /message to delete/i.test(e.message)) return { deleted: false };
    throw e;
  }
}
