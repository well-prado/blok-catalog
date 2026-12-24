// youtube/add-to-playlist@1: Adds a video to a playlist, once: one already in it stays where it is.
import { call, type Ctx, signedIn } from "../lib/client.ts";

type Input = { playlistId: string; videoId: string };
type Output = { itemId: string; added: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  signedIn(ctx, true);
  const { data: found } = await call(ctx, "GET", "/youtube/v3/playlistItems", { query: { part: "id", playlistId: input.playlistId, videoId: input.videoId } });
  if (found.items?.[0]) return { itemId: found.items[0].id, added: false };
  const { data } = await call(ctx, "POST", "/youtube/v3/playlistItems", {
    query: { part: "snippet" }, json: { snippet: { playlistId: input.playlistId, resourceId: { kind: "youtube#video", videoId: input.videoId } } }, write: true,
  });
  return { itemId: data.id, added: true };
}
