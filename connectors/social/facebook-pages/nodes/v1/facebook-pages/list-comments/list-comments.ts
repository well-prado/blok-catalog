// facebook-pages/list-comments@1: Lists a post's comments, the newest first.
import { call, type Ctx } from "../lib/client.ts";

type Input = { postId: string; limit?: number; cursor?: string };
type Output = {
  comments: { id: string; text: string; author: string | null; authorId: string | null; createdAt: string; replies: number }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/${encodeURIComponent(input.postId)}/comments`, {
    query: { fields: "id,message,from,created_time,comment_count", order: "reverse_chronological", limit: input.limit ?? 25, after: input.cursor },
  });
  const comments = data.data.map((c: any) => ({ id: c.id, text: c.message ?? "", author: c.from?.name ?? null, authorId: c.from?.id ?? null, createdAt: c.created_time, replies: c.comment_count ?? 0 }));
  return { comments, cursor: data.paging?.next ? data.paging.cursors.after : null };
}
