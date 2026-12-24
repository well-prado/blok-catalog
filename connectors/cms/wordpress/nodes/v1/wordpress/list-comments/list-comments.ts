// wordpress/list-comments@1: Lists comments, the newest first, of a post or that wait for approval.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  postId?: number;
  status?: "approve" | "hold" | "spam" | "trash";
  after?: string;
  page?: number;
  limit?: number;
};
type Output = {
  comments: { id: number; postId: number; author: string; html: string; status: string; createdAt: string; url: string }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", "/wp-json/wp/v2/comments", {
    query: { post: input.postId, status: input.status, after: input.after, page: input.page ?? 1, per_page: input.limit ?? 20 },
  });
  const comments = data.map((c: any) => ({ id: c.id, postId: c.post, author: c.author_name ?? "", html: c.content.rendered, status: c.status, createdAt: c.date_gmt, url: c.link }));
  return { comments, total: Number(headers.get("x-wp-total") ?? data.length), pages: Number(headers.get("x-wp-totalpages") ?? 1) };
}
