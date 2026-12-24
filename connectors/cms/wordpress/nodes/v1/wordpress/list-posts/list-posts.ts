// wordpress/list-posts@1: Lists posts or pages, newest first, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  type?: "posts" | "pages";
  search?: string;
  status?: string;
  after?: string;
  page?: number;
  limit?: number;
};
type Output = {
  posts: { id: number; title: string; excerpt: string; slug: string; url: string; postStatus: string; publishedAt: string }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `/wp-json/wp/v2/${input.type ?? "posts"}`, {
    query: { search: input.search, status: input.status, after: input.after, page: input.page ?? 1, per_page: input.limit ?? 10 },
  });
  const posts = data.map((p: any) => ({
    id: p.id, title: p.title.rendered, excerpt: p.excerpt?.rendered ?? "", slug: p.slug, url: p.link, postStatus: p.status, publishedAt: p.date_gmt,
  }));
  return { posts, total: Number(headers.get("x-wp-total") ?? posts.length), pages: Number(headers.get("x-wp-totalpages") ?? 1) };
}
