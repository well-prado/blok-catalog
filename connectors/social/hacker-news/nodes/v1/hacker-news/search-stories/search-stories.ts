// hacker-news/search-stories@1: Searches stories, by relevance or the newest first.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = { query: string; newest?: boolean; minPoints?: number; since?: number; limit?: number; page?: number };
type Output = {
  stories: { id: string; title: string; url: string | null; text: string | null; author: string; points: number; comments: number; createdAt: number }[];
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const filters = [input.minPoints === undefined ? "" : `points>=${input.minPoints}`, input.since === undefined ? "" : `created_at_i>${input.since}`].filter(Boolean).join(",");
  const { data } = await call(ctx, "GET", input.newest ? "/search_by_date" : "/search", {
    query: { query: input.query, tags: "story", numericFilters: filters || undefined, hitsPerPage: input.limit ?? 20, page: input.page },
  });
  return { stories: data.hits.map(storyOf), pages: data.nbPages };
}
