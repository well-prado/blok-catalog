// wordpress/get-post@1: Reads a post or a page, with its text as it is edited.
import { call, type Ctx } from "../lib/client.ts";

type Input = { type?: "posts" | "pages"; postId: number };
type Output = {
  id: number;
  title: string;
  content: string;
  excerpt: string;
  slug: string;
  url: string;
  postStatus: string;
  publishedAt: string;
  categoryIds: number[];
  tagIds: number[];
  featuredMediaId: number;
  meta: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data: p } = await call(ctx, "GET", `/wp-json/wp/v2/${input.type ?? "posts"}/${input.postId}`, { query: { context: "edit" } });
  return {
    id: p.id, title: p.title.raw ?? p.title.rendered, content: p.content.raw ?? p.content.rendered, excerpt: p.excerpt?.raw ?? "", slug: p.slug, url: p.link, postStatus: p.status,
    publishedAt: p.date_gmt ?? "", categoryIds: p.categories ?? [], tagIds: p.tags ?? [], featuredMediaId: p.featured_media ?? 0, meta: p.meta ?? {},
  };
}
