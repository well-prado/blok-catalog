// bluesky/list-posts@1: Lists an account's posts, the newest first, without what it reposted.
import { call, type Ctx, webUrl } from "../lib/client.ts";

type Input = { actor: string; replies?: boolean; limit?: number; cursor?: string };
type Output = {
  posts: { uri: string; cid: string; url: string; author: string; text: string; createdAt: string; likes: number; reposts: number; replies: number }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/xrpc/app.bsky.feed.getAuthorFeed", {
    query: { actor: input.actor, filter: input.replies ? "posts_with_replies" : "posts_no_replies", limit: input.limit, cursor: input.cursor },
  });
  return {
    posts: (data.feed ?? []).filter((x: any) => !x.reason).map((x: any) => x.post).map((p: any) => ({
      uri: p.uri, cid: p.cid, url: webUrl(p.author.did, p.uri), author: p.author.handle, text: p.record?.text ?? "", createdAt: p.record?.createdAt ?? "",
      likes: p.likeCount ?? 0, reposts: p.repostCount ?? 0, replies: p.replyCount ?? 0,
    })),
    nextCursor: data.cursor ?? null,
  };
}
