// discourse/reply-topic@1: Replies in a topic.
// Discourse takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { topicId: number; text: string; replyToPost?: number };
type Output = { status: "created" | "maybe_created"; postId?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/posts.json", { json: { topic_id: input.topicId, raw: input.text, reply_to_post_number: input.replyToPost }, write: true });
  return { status: "created", postId: data.id };
}
