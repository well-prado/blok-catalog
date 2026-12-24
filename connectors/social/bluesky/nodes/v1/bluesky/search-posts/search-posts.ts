// bluesky/search-posts@1: Finds public posts by their words.
import { call, type Ctx, webUrl } from "../lib/client.ts";

type Input = { query: string; sort?: "latest" | "top"; limit?: number; cursor?: string };
type Output = {
  posts: { uri: string; cid: string; url: string; author: string; text: string; createdAt: string; likes: number; reposts: number; replies: number }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/xrpc/app.bsky.feed.searchPosts", {
    query: { q: input.query, sort: input.sort, limit: input.limit, cursor: input.cursor },
  });
  return {
    posts: (data.posts ?? []).map((p: any) => ({
      uri: p.uri, cid: p.cid, url: webUrl(p.author.did, p.uri), author: p.author.handle, text: p.record?.text ?? "", createdAt: p.record?.createdAt ?? "",
      likes: p.likeCount ?? 0, reposts: p.repostCount ?? 0, replies: p.replyCount ?? 0,
    })),
    nextCursor: data.cursor ?? null,
  };
}
