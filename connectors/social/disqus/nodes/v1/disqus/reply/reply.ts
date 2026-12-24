// disqus/reply@1: Answers a comment, or comments on a page, as the moderator.
// Disqus takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx, postOf } from "../lib/client.ts";

type Input = { text: string; parentId?: string; threadId?: string };
type Output = {
  status: "created" | "maybe_created";
  comment?: { postId: string; threadId: string; parentId: string | null; author: string; text: string; createdAt: string; likes: number; approved: boolean; spam: boolean; deleted: boolean };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (!input.parentId === !input.threadId) throw fail("invalid_input", "give parentId or threadId, one of them");
  const { data } = await call(ctx, "POST", "/posts/create.json", { form: { message: input.text, parent: input.parentId, thread: input.threadId }, write: true });
  return { status: "created", comment: postOf(data.response) };
}
