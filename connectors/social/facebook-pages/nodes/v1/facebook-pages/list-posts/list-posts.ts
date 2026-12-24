// facebook-pages/list-posts@1: Lists the Page's posts, newest first, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { pageId: string; limit?: number; cursor?: string };
type Output = {
  posts: { id: string; message: string; createdAt: string; url: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/${encodeURIComponent(input.pageId)}/posts`, {
    query: { fields: "id,message,created_time,permalink_url", limit: input.limit ?? 25, after: input.cursor },
  });
  const posts = data.data.map((p: any) => ({ id: p.id, message: p.message ?? "", createdAt: p.created_time, url: p.permalink_url ?? null }));
  return { posts, cursor: data.paging?.next ? (data.paging.cursors?.after ?? null) : null };
}
