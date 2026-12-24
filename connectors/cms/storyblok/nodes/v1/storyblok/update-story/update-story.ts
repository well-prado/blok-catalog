// storyblok/update-story@1: Changes a story's name, slug or content, and publishes it when asked.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = { id: string; name?: string; slug?: string; content?: Record<string, unknown>; publish?: boolean };
type Output = { story: { id: string; name: string; slug: string; published: boolean; updatedAt: string | null } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/stories/${encodeURIComponent(input.id)}`, {
    json: { story: { name: input.name, slug: input.slug, content: input.content }, publish: input.publish ? 1 : undefined },
  });
  return { story: storyOf(data.story) };
}
