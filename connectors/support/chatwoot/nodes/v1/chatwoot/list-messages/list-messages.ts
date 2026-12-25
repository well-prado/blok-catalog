// chatwoot/list-messages@1: Reads the last 20 messages of a conversation, or those before one, oldest first.
import { call, type Ctx, messageOf } from "../lib/client.ts";

type Input = { conversationId: number; before?: number };
type Output = {
  messages: { id: number; kind: "incoming" | "outgoing" | "activity" | "template"; text: string; private: boolean; senderName: string | null; files: string[]; at: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/conversations/${input.conversationId}/messages`, { query: { before: input.before } });
  return { messages: data.payload.map(messageOf) };
}
