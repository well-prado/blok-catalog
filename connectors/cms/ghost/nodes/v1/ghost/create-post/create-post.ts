// ghost/create-post@1: Writes a post from HTML: a draft, a published one or a scheduled one.
// Ghost takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx, postOf } from "../lib/client.ts";

type Input = {
  title: string;
  html: string;
  status?: "draft" | "published" | "scheduled";
  publishAt?: string;
  tags?: string[];
  excerpt?: string;
  featureImage?: string;
  slug?: string;
};
type Output = {
  status: "created" | "maybe_created";
  post?: { id: string; title: string; slug: string; status: string; url: string; publishedAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (input.status === "scheduled" && !input.publishAt) throw fail("invalid_input", "a scheduled post needs publishAt");
  const post = {
    title: input.title, html: input.html, status: input.status ?? "draft", published_at: input.publishAt, tags: input.tags, custom_excerpt: input.excerpt,
    feature_image: input.featureImage, slug: input.slug,
  };
  const { data } = await call(ctx, "POST", "/ghost/api/admin/posts/", { query: { source: "html" }, json: { posts: [post] }, write: true });
  return { status: "created", post: postOf(data.posts[0]) };
}
