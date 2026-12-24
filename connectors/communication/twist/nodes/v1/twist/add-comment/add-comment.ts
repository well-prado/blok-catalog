// twist/add-comment@1: Answers a thread, and closes or reopens it when asked.
// Twist takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { threadId: string; content: string; recipients?: number[]; action?: "close" | "reopen" };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/comments/add", {
    form: { thread_id: input.threadId, content: input.content, recipients: input.recipients && JSON.stringify(input.recipients), thread_action: input.action }, write: true,
  });
  return { status: "sent", id: String(data.id) };
}
