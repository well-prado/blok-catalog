// spotify/recently-played@1: Lists the tracks the account played last.
import { call, type Ctx, trackOf } from "../lib/client.ts";

type Input = { limit?: number; after?: number };
type Output = {
  plays: { track: { id: string; uri: string; name: string; artists: string[]; album: string; durationMs: number; url: string }; playedAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/me/player/recently-played", { query: { limit: input.limit ?? 20, after: input.after } });
  return { plays: data.items.map((x: any) => ({ track: trackOf(x.track), playedAt: x.played_at })) };
}
