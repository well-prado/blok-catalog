// storyblok/list-stories@1: Lists stories, by folder or words, a page at a time.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = { startsWith?: string; search?: string; limit?: number; page?: number };
type Output = {
  stories: { id: string; name: string; slug: string; published: boolean; updatedAt: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", "/stories", {
    query: { starts_with: input.startsWith, text_search: input.search, story_only: true, per_page: input.limit ?? 25, page: input.page },
  });
  return { stories: data.stories.map(storyOf), total: Number(headers.get("total") ?? data.stories.length) };
}
