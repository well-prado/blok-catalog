// reddit/search-posts@1: Searches posts on all of Reddit or in one subreddit.
import { call, type Ctx, postOf } from "../lib/client.ts";

type Input = {
  query: string;
  subreddit?: string;
  sort?: "relevance" | "hot" | "top" | "new" | "comments";
  period?: "hour" | "day" | "week" | "month" | "year" | "all";
  limit?: number;
  after?: string;
};
type Output = {
  posts: { id: string; title: string; text: string; url: string; permalink: string; subreddit: string; author: string; score: number; comments: number; nsfw: boolean; createdAt: number }[];
  after: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", input.subreddit ? `/r/${encodeURIComponent(input.subreddit)}/search` : "/search", {
    query: {
      q: input.query, restrict_sr: input.subreddit ? true : undefined, sort: input.sort, t: input.period, type: "link",
      limit: input.limit ?? 25, after: input.after, raw_json: 1,
    },
  });
  return { posts: data.data.children.map(postOf), after: data.data.after ?? null };
}
