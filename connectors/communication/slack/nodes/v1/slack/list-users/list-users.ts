// slack/list-users@1: Lists the workspace's people and bots, one page at a time.
import { call, type Ctx, userOf } from "../lib/client.ts";

type Input = { limit?: number; cursor?: string };
type Output = {
  users: { id: string; name: string; realName: string | null; email: string | null; isBot: boolean; deleted: boolean; timezone: string | null }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/users.list", { query: { limit: input.limit ?? 200, cursor: input.cursor } });
  return { users: (data.members ?? []).map(userOf), nextCursor: data.response_metadata?.next_cursor || null };
}
