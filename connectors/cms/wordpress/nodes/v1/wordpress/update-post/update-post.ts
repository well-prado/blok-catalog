// wordpress/update-post@1: Changes a post or a page. Repeating it writes the same values again.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  postId: number;
  type?: "posts" | "pages";
  title?: string;
  content?: string;
  excerpt?: string;
  status?: "draft" | "publish" | "pending" | "private" | "future";
  featuredMediaId?: number;
};
type Output = { id: number; url: string; postStatus: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/wp-json/wp/v2/${input.type ?? "posts"}/${input.postId}`, {
    json: { title: input.title, content: input.content, excerpt: input.excerpt, status: input.status, featured_media: input.featuredMediaId },
  });
  return { id: data.id, url: data.link, postStatus: data.status };
}
