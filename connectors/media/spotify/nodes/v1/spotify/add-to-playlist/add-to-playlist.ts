// spotify/add-to-playlist@1: Adds tracks or episodes to a playlist.
// Spotify takes no idempotency key, so a step that has started before does nothing and answers maybe_added.
import { call, type Ctx } from "../lib/client.ts";

type Input = { playlistId: string; uris: string[]; position?: number };
type Output = { status: "added" | "maybe_added"; snapshotId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_added" };
  const { data } = await call(ctx, "POST", `/playlists/${encodeURIComponent(input.playlistId)}/items`, { json: { uris: input.uris, position: input.position }, write: true });
  return { status: "added", snapshotId: data.snapshot_id };
}
