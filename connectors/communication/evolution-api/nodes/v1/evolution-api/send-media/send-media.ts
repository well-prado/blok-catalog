// evolution-api/send-media@1: Sends an image, a video, a document or a voice message.
// Evolution API takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  instance: string;
  number: string;
  kind: "image" | "video" | "document" | "audio";
  url?: string;
  contentBase64?: string;
  contentType: string;
  fileName?: string;
  caption?: string;
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string; chatId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (!input.url === !input.contentBase64) throw fail("invalid_input", "give url or contentBase64, one of them");
  const file = input.url ?? input.contentBase64!.replace(/^data:[^,]*,/, "");
  const instance = encodeURIComponent(input.instance);
  const { data } = input.kind === "audio"
    ? await call(ctx, "POST", `/message/sendWhatsAppAudio/${instance}`, { json: { number: input.number, audio: file }, write: true })
    : await call(ctx, "POST", `/message/sendMedia/${instance}`, {
        json: { number: input.number, mediatype: input.kind, mimetype: input.contentType, media: file, fileName: input.fileName, caption: input.caption },
        write: true,
      });
  return { status: "sent", messageId: data.key.id, chatId: data.key.remoteJid };
}
