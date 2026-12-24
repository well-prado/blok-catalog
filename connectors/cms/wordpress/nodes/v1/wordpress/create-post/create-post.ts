// wordpress/create-post@1: Creates a post or a page, as a draft unless status says otherwise.
// WordPress takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  title: string;
  content?: string;
  type?: "posts" | "pages";
  status?: "draft" | "publish" | "pending" | "private" | "future";
  date?: string;
  excerpt?: string;
  slug?: string;
  categoryIds?: number[];
  tagIds?: number[];
  featuredMediaId?: number;
};
type Output = { status: "created" | "maybe_created"; id?: number; url?: string; postStatus?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/wp-json/wp/v2/${input.type ?? "posts"}`, {
    json: {
      title: input.title, content: input.content, status: input.status ?? "draft", date: input.date, excerpt: input.excerpt, slug: input.slug,
      categories: input.categoryIds, tags: input.tagIds, featured_media: input.featuredMediaId,
    },
    write: true,
  });
  return { status: "created", id: data.id, url: data.link, postStatus: data.status };
}
