// instagram/list-comments@1: Lists the comments of a post or reel.
import { call, type Ctx } from "../lib/client.ts";

type Input = { mediaId: string; limit?: number; cursor?: string };
type Output = {
  comments: { id: string; text: string; username: string; createdAt: string; likes: number }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/${encodeURIComponent(input.mediaId)}/comments`, { query: { fields: "id,text,username,timestamp,like_count", limit: input.limit ?? 25, after: input.cursor } });
  const comments = data.data.map((c: any) => ({ id: c.id, text: c.text ?? "", username: c.username ?? "", createdAt: c.timestamp, likes: c.like_count ?? 0 }));
  return { comments, cursor: data.paging?.next ? data.paging.cursors.after : null };
}
