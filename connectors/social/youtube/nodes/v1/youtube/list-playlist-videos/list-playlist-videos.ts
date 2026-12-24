// youtube/list-playlist-videos@1: Lists a playlist's videos, or a channel's uploads, one page at a time. It costs
// 1 unit, against 100 for a search.
import { call, type Ctx, signedIn } from "../lib/client.ts";

type Input = { playlistId: string; limit?: number; pageToken?: string };
type Output = {
  videos: { itemId: string; videoId: string; title: string; description: string; publishedAt: string | null; position: number }[];
  nextPageToken: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  signedIn(ctx);
  const { data } = await call(ctx, "GET", "/youtube/v3/playlistItems", {
    query: { part: "snippet,contentDetails", playlistId: input.playlistId, maxResults: input.limit, pageToken: input.pageToken },
  });
  const videos = (data.items ?? []).map((x: any) => ({
    itemId: x.id, videoId: x.contentDetails.videoId, title: x.snippet.title, description: x.snippet.description ?? "",
    publishedAt: x.contentDetails.videoPublishedAt ?? null, position: x.snippet.position ?? 0,
  }));
  return { videos, nextPageToken: data.nextPageToken ?? null };
}
