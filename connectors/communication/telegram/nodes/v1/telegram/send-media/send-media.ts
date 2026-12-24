// telegram/send-media@1: Sends a photo, document, audio, video or voice message, by public URL, Telegram file id
// or its bytes.
// Telegram takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx, replyMarkup } from "../lib/client.ts";

type Input = {
  chatId: string;
  type: "photo" | "document" | "audio" | "video" | "voice";
  media?: string;
  contentBase64?: string;
  filename?: string;
  caption?: string;
  parseMode?: "HTML" | "MarkdownV2";
  buttons?: { text: string; url?: string; data?: string }[][];
};
type Output = { status: "sent" | "maybe_sent"; messageId?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if ((input.media === undefined) === (input.contentBase64 === undefined)) throw fail("invalid_input", "give media or contentBase64, one of them");
  const method = `/send${input.type[0]!.toUpperCase()}${input.type.slice(1)}`;
  const fields = { chat_id: input.chatId, caption: input.caption, parse_mode: input.parseMode, reply_markup: replyMarkup(input.buttons) };
  if (input.media !== undefined) {
    const { data } = await call(ctx, "POST", method, { json: { ...fields, [input.type]: input.media }, write: true });
    return { status: "sent", messageId: data.result.message_id };
  }
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) body.set(k, typeof v === "string" ? v : JSON.stringify(v));
  body.set(input.type, new Blob([Buffer.from(input.contentBase64!, "base64")]), input.filename ?? input.type);
  const { data } = await call(ctx, "POST", method, { body, write: true });
  return { status: "sent", messageId: data.result.message_id };
}
