// spotify/create-playlist@1: Creates a playlist in the token's account.
// Spotify takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name: string; description?: string; public?: boolean; collaborative?: boolean };
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/me/playlists", {
    json: { name: input.name, description: input.description, public: input.public ?? false, collaborative: input.collaborative },
    write: true,
  });
  return { status: "created", id: data.id, url: data.external_urls?.spotify ?? "" };
}
