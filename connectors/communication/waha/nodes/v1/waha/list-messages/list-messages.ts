// waha/list-messages@1: Lists a chat's messages, the newest first.
import { call, type Ctx } from "../lib/client.ts";

type Input = { session?: string; chatId: string; limit?: number };
type Output = {
  messages: { messageId: string; fromMe: boolean; author: string | null; text: string; hasFile: boolean; at: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/api/${encodeURIComponent(input.session ?? "default")}/chats/${encodeURIComponent(input.chatId)}/messages`;
  const { data } = await call(ctx, "GET", path, { query: { limit: input.limit ?? 50, downloadMedia: false } });
  return {
    messages: (data ?? []).map((m: any) => ({
      messageId: m.id, fromMe: m.fromMe === true, author: m.participant || null, text: m.body ?? "", hasFile: m.hasMedia === true, at: new Date(m.timestamp * 1000).toISOString(),
    })),
  };
}
