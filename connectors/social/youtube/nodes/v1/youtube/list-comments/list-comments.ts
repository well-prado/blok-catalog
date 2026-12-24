// youtube/list-comments@1: Lists a video's top comments, newest first, a page at a time.
import { call, type Ctx, signedIn } from "../lib/client.ts";

type Input = { videoId: string; limit?: number; cursor?: string };
type Output = {
  comments: { id: string; author: string; text: string; likes: number; replies: number; publishedAt: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  signedIn(ctx);
  const { data } = await call(ctx, "GET", "/youtube/v3/commentThreads", {
    query: { part: "snippet", videoId: input.videoId, order: "time", textFormat: "plainText", maxResults: input.limit ?? 20, pageToken: input.cursor },
  });
  const comments = data.items.map((c: any) => {
    const top = c.snippet.topLevelComment.snippet;
    return { id: c.id, author: top.authorDisplayName, text: top.textDisplay, likes: top.likeCount ?? 0, replies: c.snippet.totalReplyCount ?? 0, publishedAt: top.publishedAt };
  });
  return { comments, cursor: data.nextPageToken ?? null };
}
