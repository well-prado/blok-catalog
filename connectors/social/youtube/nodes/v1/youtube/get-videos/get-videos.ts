// youtube/get-videos@1: Reads up to 50 videos' details and counts.
import { call, type Ctx, signedIn } from "../lib/client.ts";

type Input = { videoIds: string[] };
type Output = {
  videos: { id: string; title: string; description: string; channelTitle: string; duration: string; views: number; likes: number; comments: number; tags: string[] }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  signedIn(ctx);
  const { data } = await call(ctx, "GET", "/youtube/v3/videos", { query: { part: "snippet,contentDetails,statistics", id: input.videoIds.join(","), maxResults: 50 } });
  const videos = data.items.map((v: any) => ({
    id: v.id, title: v.snippet.title, description: v.snippet.description, channelTitle: v.snippet.channelTitle, duration: v.contentDetails?.duration ?? "",
    views: Number(v.statistics?.viewCount ?? 0), likes: Number(v.statistics?.likeCount ?? 0), comments: Number(v.statistics?.commentCount ?? 0),
    tags: v.snippet.tags ?? [],
  }));
  return { videos };
}
