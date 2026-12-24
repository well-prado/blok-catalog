// spotify/search-tracks@1: Searches tracks.
import { call, type Ctx, trackOf } from "../lib/client.ts";

type Input = { query: string; market?: string; limit?: number; offset?: number };
type Output = {
  tracks: { id: string; uri: string; name: string; artists: string[]; album: string; durationMs: number; url: string }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/search", { query: { q: input.query, type: "track", market: input.market, limit: input.limit ?? 5, offset: input.offset } });
  return { tracks: data.tracks.items.filter(Boolean).map(trackOf), total: data.tracks.total };
}
