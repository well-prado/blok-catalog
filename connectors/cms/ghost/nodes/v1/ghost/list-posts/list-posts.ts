// ghost/list-posts@1: Lists posts, the newest first, a page at a time.
import { call, type Ctx, postOf } from "../lib/client.ts";

type Input = { filter?: string; limit?: number; page?: number };
type Output = {
  posts: { id: string; title: string; slug: string; status: string; url: string; publishedAt: string | null }[];
  total: number;
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/ghost/api/admin/posts/", { query: { filter: input.filter, limit: input.limit ?? 15, page: input.page } });
  const { pagination } = data.meta;
  return { posts: data.posts.map(postOf), total: pagination.total, more: pagination.next !== null };
}
