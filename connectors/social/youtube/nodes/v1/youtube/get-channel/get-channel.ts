// youtube/get-channel@1: Reads a channel by @handle or id, or the account's own: its numbers and the playlist of
// its uploads.
import { call, fail, type Ctx, signedIn } from "../lib/client.ts";

type Input = { handle?: string; channelId?: string };
type Output = {
  channelId: string;
  title: string;
  description: string;
  handle: string | null;
  subscribers: number | null;
  views: number;
  videos: number;
  uploadsPlaylistId: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const mine = !input.handle && !input.channelId;
  signedIn(ctx, mine);
  const { data } = await call(ctx, "GET", "/youtube/v3/channels", {
    query: { part: "snippet,statistics,contentDetails", forHandle: input.handle, id: input.handle ? undefined : input.channelId, mine: mine || undefined },
  });
  const c = data.items?.[0];
  if (!c) throw fail("not_found", "there is no such channel");
  return {
    channelId: c.id, title: c.snippet.title, description: c.snippet.description ?? "", handle: c.snippet.customUrl ?? null,
    subscribers: c.statistics.hiddenSubscriberCount ? null : Number(c.statistics.subscriberCount), views: Number(c.statistics.viewCount),
    videos: Number(c.statistics.videoCount), uploadsPlaylistId: c.contentDetails.relatedPlaylists.uploads,
  };
}
