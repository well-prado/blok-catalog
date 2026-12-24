// slack/list-channels@1: Lists the workspace's channels, one page at a time.
import { call, type Ctx, channelOf } from "../lib/client.ts";

type Input = {
  types?: ("public_channel" | "private_channel" | "mpim" | "im")[];
  includeArchived?: boolean;
  limit?: number;
  cursor?: string;
};
type Output = {
  channels: { id: string; name: string | null; isPrivate: boolean; isArchived: boolean; isMember: boolean; topic: string; members: number | null }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/conversations.list", {
    query: { types: input.types?.join(","), exclude_archived: !input.includeArchived, limit: input.limit ?? 200, cursor: input.cursor },
  });
  return { channels: (data.channels ?? []).map(channelOf), nextCursor: data.response_metadata?.next_cursor || null };
}
