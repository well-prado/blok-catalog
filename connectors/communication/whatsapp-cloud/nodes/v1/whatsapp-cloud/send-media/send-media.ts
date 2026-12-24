// whatsapp-cloud/send-media@1: Sends an image, video, audio, document or sticker, by public URL or by the id of
// upload-media.
// WhatsApp takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { fail, type Ctx, message } from "../lib/client.ts";

type Input = {
  to: string;
  type: "image" | "video" | "audio" | "document" | "sticker";
  url?: string;
  mediaId?: string;
  caption?: string;
  filename?: string;
  replyTo?: string;
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if ((input.url === undefined) === (input.mediaId === undefined)) throw fail("invalid_input", "give url or mediaId, one of them");
  if (input.caption && (input.type === "audio" || input.type === "sticker")) throw fail("invalid_input", `WhatsApp shows no caption on ${input.type}`);
  const filename = input.type === "document" ? input.filename : undefined;
  return message(ctx, input.to, input.type, { link: input.url, id: input.mediaId, caption: input.caption, filename }, input.replyTo);
}
