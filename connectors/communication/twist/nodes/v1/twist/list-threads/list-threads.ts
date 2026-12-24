// twist/list-threads@1: Lists a channel's threads, the last updated first.
import { call, type Ctx, threadOf } from "../lib/client.ts";

type Input = { channelId: string; limit?: number; newerThan?: number };
type Output = {
  threads: { id: string; title: string; content: string; channelId: string; creatorId: string; comments: number }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/threads/get", { query: { channel_id: input.channelId, limit: input.limit ?? 20, newer_than_ts: input.newerThan } });
  return { threads: data.map(threadOf) };
}
