// instagram/list-media@1: Lists the account's published media, newest first, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { accountId: string; limit?: number; cursor?: string };
type Output = {
  media: { id: string; type: string; caption: string; url: string; likes: number; comments: number; publishedAt: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/${encodeURIComponent(input.accountId)}/media`, {
    query: { fields: "id,media_type,caption,permalink,like_count,comments_count,timestamp", limit: input.limit ?? 25, after: input.cursor },
  });
  const media = data.data.map((m: any) => ({
    id: m.id, type: m.media_type, caption: m.caption ?? "", url: m.permalink,
    likes: m.like_count ?? 0, comments: m.comments_count ?? 0, publishedAt: m.timestamp,
  }));
  return { media, cursor: data.paging?.next ? (data.paging.cursors?.after ?? null) : null };
}
