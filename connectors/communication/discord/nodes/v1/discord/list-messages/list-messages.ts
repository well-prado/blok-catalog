// discord/list-messages@1: Lists a channel's messages, newest first.
import { call, type Ctx, messageOf } from "../lib/client.ts";

type Input = { channelId: string; limit?: number; before?: string; after?: string };
type Output = {
  messages: { id: string; channelId: string; authorId: string; author: string; isBot: boolean; content: string; attachments: { name: string; url: string; size: number }[]; createdAt: string; editedAt: string | null; replyToId: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/channels/${input.channelId}/messages`, { query: { limit: input.limit, before: input.before, after: input.after } });
  return { messages: data.map(messageOf) };
}
