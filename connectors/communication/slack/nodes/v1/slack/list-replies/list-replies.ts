// slack/list-replies@1: Lists the messages of a thread, the first one included, oldest first.
import { call, type Ctx, messageOf } from "../lib/client.ts";

type Input = { channel: string; threadTs: string; limit?: number; cursor?: string };
type Output = {
  messages: { ts: string; user: string | null; text: string; threadTs: string | null; replyCount: number; botId: string | null; type: string }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/conversations.replies", {
    query: { channel: input.channel, ts: input.threadTs, limit: input.limit ?? 100, cursor: input.cursor },
  });
  return { messages: (data.messages ?? []).map(messageOf), nextCursor: data.response_metadata?.next_cursor || null };
}
