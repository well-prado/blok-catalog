// reddit/list-posts@1: Lists a subreddit's posts, a page at a time.
import { call, type Ctx, postOf } from "../lib/client.ts";

type Input = {
  subreddit: string;
  sort?: "hot" | "new" | "top" | "rising" | "controversial";
  period?: "hour" | "day" | "week" | "month" | "year" | "all";
  limit?: number;
  after?: string;
};
type Output = {
  posts: { id: string; title: string; text: string; url: string; permalink: string; subreddit: string; author: string; score: number; comments: number; nsfw: boolean; createdAt: number }[];
  after: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/r/${encodeURIComponent(input.subreddit)}/${input.sort ?? "hot"}`;
  const { data } = await call(ctx, "GET", path, { query: { t: input.period, limit: input.limit ?? 25, after: input.after, raw_json: 1 } });
  return { posts: data.data.children.map(postOf), after: data.data.after ?? null };
}
