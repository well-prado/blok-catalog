// storyblok/create-story@1: Writes a story, as a draft or published; a slug that is taken is invalid_input.
// Storyblok takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = {
  name: string;
  slug: string;
  content: Record<string, unknown>;
  folderId?: number;
  publish?: boolean;
  tags?: string[];
};
type Output = {
  status: "created" | "maybe_created";
  story?: { id: string; name: string; slug: string; published: boolean; updatedAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/stories", {
    json: { story: { name: input.name, slug: input.slug, content: input.content, parent_id: input.folderId, tag_list: input.tags }, publish: input.publish ? 1 : undefined }, write: true,
  });
  return { status: "created", story: storyOf(data.story) };
}
