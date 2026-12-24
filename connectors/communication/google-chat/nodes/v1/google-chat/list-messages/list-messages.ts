// google-chat/list-messages@1: Lists a space's messages, the newest first.
import { call, type Ctx, spacePath } from "../lib/client.ts";

type Input = { channel: string; filter?: string; limit?: number; pageToken?: string };
type Output = {
  messages: { id: string; text: string; senderId: string | null; threadId: string | null; createdAt: string }[];
  nextPageToken: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${spacePath(input.channel)}/messages`, {
    query: { pageSize: input.limit ?? 25, pageToken: input.pageToken, filter: input.filter, orderBy: "createTime DESC" },
  });
  const messages = (data.messages ?? []).map((m: any) => ({ id: m.name, text: m.text ?? "", senderId: m.sender?.name ?? null, threadId: m.thread?.name ?? null, createdAt: m.createTime }));
  return { messages, nextPageToken: data.nextPageToken || null };
}
