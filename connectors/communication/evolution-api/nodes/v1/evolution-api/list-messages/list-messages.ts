// evolution-api/list-messages@1: Lists the messages the server keeps of a chat, the newest first.
import { call, type Ctx, textOf } from "../lib/client.ts";

type Input = { instance: string; chatId: string; limit?: number; page?: number };
type Output = {
  messages: { messageId: string; fromMe: boolean; author: string | null; name: string | null; type: string; text: string | null; at: string }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/chat/findMessages/${encodeURIComponent(input.instance)}`, {
    json: { where: { key: { remoteJid: input.chatId } }, page: input.page ?? 1, offset: input.limit ?? 50 }, // offset is the page's size
  });
  const { records = [], total = 0, pages = 0 } = data.messages ?? {};
  return {
    messages: records.map((m: any) => ({
      messageId: m.key.id, fromMe: m.key.fromMe === true, author: m.key.participant ?? null, name: m.pushName ?? null, type: m.messageType ?? "", text: textOf(m.message),
      at: new Date(Number(m.messageTimestamp) * 1000).toISOString(),
    })),
    total, pages,
  };
}
