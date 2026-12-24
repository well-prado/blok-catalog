// instagram/reply-comment@1: Answers a comment, under it.
// Instagram takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { commentId: string; text: string };
type Output = { status: "created" | "maybe_created"; commentId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(input.commentId)}/replies`, { json: { message: input.text }, write: true });
  return { status: "created", commentId: data.id };
}
