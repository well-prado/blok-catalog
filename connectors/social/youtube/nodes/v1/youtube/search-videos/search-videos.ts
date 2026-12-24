// youtube/search-videos@1: Searches public videos by words or lists a channel's, a page at a time. A search costs
// 100 units of the daily quota (10,000 by default).
import { call, fail, type Ctx, signedIn } from "../lib/client.ts";

type Input = {
  query?: string;
  channelId?: string;
  order?: "relevance" | "date" | "viewCount" | "rating";
  publishedAfter?: string;
  region?: string;
  limit?: number;
  cursor?: string;
};
type Output = {
  videos: { id: string; title: string; description: string; channelId: string; channelTitle: string; publishedAt: string; url: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  signedIn(ctx);
  if (!input.query && !input.channelId) throw fail("invalid_input", "give query or channelId");
  const { data } = await call(ctx, "GET", "/youtube/v3/search", {
    query: {
      part: "snippet", type: "video", q: input.query, channelId: input.channelId, order: input.order, publishedAfter: input.publishedAfter,
      regionCode: input.region, maxResults: input.limit ?? 10, pageToken: input.cursor,
    },
  });
  const videos = data.items.map((v: any) => ({
    id: v.id.videoId, title: v.snippet.title, description: v.snippet.description, channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle,
    publishedAt: v.snippet.publishedAt, url: `https://www.youtube.com/watch?v=${v.id.videoId}`,
  }));
  return { videos, cursor: data.nextPageToken ?? null };
}
