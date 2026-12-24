// discourse/create-topic@1: Opens a topic.
// Discourse takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { title: string; text: string; categoryId?: number; tags?: string[] };
type Output = { status: "created" | "maybe_created"; topicId?: number; postId?: number; slug?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/posts.json", { json: { title: input.title, raw: input.text, category: input.categoryId, tags: input.tags }, write: true });
  return { status: "created", topicId: data.topic_id, postId: data.id, slug: data.topic_slug };
}
