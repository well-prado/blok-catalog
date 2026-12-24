// evolution-api/send-text@1: Sends a WhatsApp text.
// Evolution API takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  instance: string;
  number: string;
  text: string;
  replyTo?: string;
  linkPreview?: boolean;
  typingMs?: number;
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string; chatId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", `/message/sendText/${encodeURIComponent(input.instance)}`, {
    json: { number: input.number, text: input.text, delay: input.typingMs, linkPreview: input.linkPreview, quoted: input.replyTo ? { key: { id: input.replyTo } } : undefined },
    write: true,
  });
  return { status: "sent", messageId: data.key.id, chatId: data.key.remoteJid };
}
