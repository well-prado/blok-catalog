// gmail/reply@1: Answers a message in its thread, to whoever it says to answer.
// Gmail takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";
import { mail } from "../lib/mime.ts";
import { answerTo } from "../lib/thread.ts";

type Input = { messageId: string; text?: string; html?: string; to?: string; cc?: string; from?: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string; threadId?: string; to?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { threadId, ...thread } = await answerTo(ctx, input.messageId);
  const { to, raw } = mail({ ...thread, to: input.to ?? thread.to, cc: input.cc, from: input.from, text: input.text, html: input.html });
  const got = await gmail(ctx, "POST", "/gmail/v1/users/me/messages/send", { raw, threadId }, "; the message may have been sent");
  return { status: "sent", messageId: got.id, threadId: got.threadId, to };
}
