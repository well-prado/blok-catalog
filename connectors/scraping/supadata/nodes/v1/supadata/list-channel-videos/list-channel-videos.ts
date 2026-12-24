// supadata/list-channel-videos@1: Lists a YouTube channel's newest videos, Shorts and lives by id.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channel: string; limit?: number; type?: "all" | "video" | "short" | "live" };
type Output = { videoIds: string[]; shortIds: string[]; liveIds: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/youtube/channel/videos", { query: { id: input.channel, limit: input.limit, type: input.type } });
  return { videoIds: data.videoIds ?? [], shortIds: data.shortIds ?? [], liveIds: data.liveIds ?? [] };
}
