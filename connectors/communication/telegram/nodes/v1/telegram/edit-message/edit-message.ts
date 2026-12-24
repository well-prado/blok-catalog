// telegram/edit-message@1: Changes the text and buttons of a message the bot sent. Repeating it leaves the message
// as it is.
import { call, type Ctx, replyMarkup } from "../lib/client.ts";

type Input = {
  chatId: string;
  messageId: number;
  text: string;
  parseMode?: "HTML" | "MarkdownV2";
  buttons?: { text: string; url?: string; data?: string }[][];
};
type Output = { messageId: number; changed: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const json = {
    chat_id: input.chatId, message_id: input.messageId, text: input.text, parse_mode: input.parseMode, reply_markup: replyMarkup(input.buttons),
  };
  try {
    await call(ctx, "POST", "/editMessageText", { json });
    return { messageId: input.messageId, changed: true };
  } catch (e: any) {
    if (e?.code === "invalid_input" && /message is not modified/i.test(e.message)) return { messageId: input.messageId, changed: false };
    throw e;
  }
}
