// discourse/search@1: Searches topics and posts.
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string; page?: number };
type Output = {
  topics: { id: number; title: string; slug: string; createdAt: string }[];
  posts: { id: number; topicId: number; author: string; excerpt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/search.json", { query: { q: input.query, page: input.page } });
  return {
    topics: (data.topics ?? []).map((t: any) => ({ id: t.id, title: t.title, slug: t.slug, createdAt: t.created_at })),
    posts: (data.posts ?? []).map((p: any) => ({ id: p.id, topicId: p.topic_id, author: p.username, excerpt: p.blurb ?? "" })),
  };
}
