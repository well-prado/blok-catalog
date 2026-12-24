// slack/list-messages@1: Lists a channel's messages, newest first, one page at a time.
import { call, type Ctx, messageOf } from "../lib/client.ts";

type Input = { channel: string; oldest?: string; latest?: string; limit?: number; cursor?: string };
type Output = {
  messages: { ts: string; user: string | null; text: string; threadTs: string | null; replyCount: number; botId: string | null; type: string }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/conversations.history", { query: { ...input, limit: input.limit ?? 100 } });
  return { messages: (data.messages ?? []).map(messageOf), nextCursor: data.response_metadata?.next_cursor || null };
}
