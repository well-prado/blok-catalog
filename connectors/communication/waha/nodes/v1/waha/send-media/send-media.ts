// waha/send-media@1: Sends an image, a video, a voice message or a document.
// WAHA takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  session?: string;
  chatId: string;
  kind: "image" | "video" | "voice" | "document";
  url?: string;
  contentBase64?: string;
  contentType: string;
  fileName?: string;
  caption?: string;
  convert?: boolean;
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string | null };

const PATHS = { image: "/api/sendImage", video: "/api/sendVideo", voice: "/api/sendVoice", document: "/api/sendFile" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (!input.url === !input.contentBase64) throw fail("invalid_input", "give url or contentBase64, one of them");
  const { data } = await call(ctx, "POST", PATHS[input.kind], {
    json: {
      session: input.session ?? "default", chatId: input.chatId, caption: input.kind === "voice" ? undefined : input.caption, convert: input.convert,
      file: { mimetype: input.contentType, filename: input.fileName, url: input.url, data: input.contentBase64?.replace(/^data:[^,]*,/, "") },
    },
    write: true,
  });
  return { status: "sent", messageId: data?.id?._serialized ?? data?.id ?? data?.key?.id ?? null };
}
