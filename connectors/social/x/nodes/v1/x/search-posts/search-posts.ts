// x/search-posts@1: Searches the posts of the last 7 days, newest first, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string; limit?: number; sinceId?: string; cursor?: string };
type Output = {
  posts: { id: string; text: string; authorId: string; username: string | null; createdAt: string; likes: number; url: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/2/tweets/search/recent", {
    query: {
      query: input.query, max_results: input.limit ?? 10, since_id: input.sinceId, next_token: input.cursor,
      "tweet.fields": "created_at,public_metrics,author_id", expansions: "author_id",
    },
  });
  const names = new Map((data.includes?.users ?? []).map((u: any) => [u.id, u.username as string]));
  const posts = (data.data ?? []).map((p: any) => ({
    id: p.id, text: p.text, authorId: p.author_id, username: names.get(p.author_id) ?? null, createdAt: p.created_at,
    likes: p.public_metrics?.like_count ?? 0, url: `https://x.com/i/status/${p.id}`,
  }));
  return { posts, cursor: data.meta?.next_token ?? null };
}
