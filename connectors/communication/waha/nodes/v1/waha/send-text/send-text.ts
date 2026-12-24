// waha/send-text@1: Sends a WhatsApp text.
// WAHA takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { session?: string; chatId: string; text: string; replyTo?: string; linkPreview?: boolean };
type Output = { status: "sent" | "maybe_sent"; messageId?: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/api/sendText", {
    json: { session: input.session ?? "default", chatId: input.chatId, text: input.text, reply_to: input.replyTo, linkPreview: input.linkPreview }, write: true,
  });
  return { status: "sent", messageId: data?.id?._serialized ?? data?.id ?? data?.key?.id ?? null }; // each engine answers its own way
}
