// rocketchat/list-channels@1: Lists the public channels, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { limit?: number; offset?: number };
type Output = { channels: { id: string; name: string; members: number; topic: string }[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v1/channels.list", { query: { count: input.limit ?? 50, offset: input.offset } });
  return { channels: data.channels.map((c: any) => ({ id: c._id, name: c.name, members: c.usersCount ?? 0, topic: c.topic ?? "" })), total: data.total };
}
