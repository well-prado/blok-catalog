// youtube/create-playlist@1: Creates a playlist.
// YouTube takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, signedIn } from "../lib/client.ts";

type Input = { title: string; description?: string; privacy?: "private" | "unlisted" | "public" };
type Output = { status: "created" | "maybe_created"; playlistId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  signedIn(ctx, true);
  const { data } = await call(ctx, "POST", "/youtube/v3/playlists", {
    query: { part: "snippet,status" }, write: true,
    json: { snippet: { title: input.title, description: input.description }, status: { privacyStatus: input.privacy ?? "private" } },
  });
  return { status: "created", playlistId: data.id };
}
