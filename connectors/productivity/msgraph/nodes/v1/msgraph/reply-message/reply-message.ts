// msgraph/reply-message@1: Answers an email, to its sender or to all, in the same conversation.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { graph, mailbox, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { user?: string; messageId: string; text: string; html?: boolean; all?: boolean };
type Output = { status: "sent" | "maybe_sent" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  await graph(ctx, "POST", `${mailbox(ctx, input.user)}/messages/${encodeURIComponent(input.messageId)}/${input.all ? "replyAll" : "reply"}`, {
    body: { message: { body: { contentType: input.html ? "html" : "text", content: input.text } } }, maybe: "; the answer may have been sent",
  });
  return { status: "sent" };
}
