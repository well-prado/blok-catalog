// zulip/list-messages@1: Reads the last messages of a channel or of one topic, the oldest first.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channel: string; topic?: string; limit?: number; before?: string };
type Output = { messages: { id: string; sender: string; topic: string; content: string; sentAt: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const narrow = [{ operator: "stream", operand: input.channel }, ...(input.topic ? [{ operator: "topic", operand: input.topic }] : [])];
  const { data } = await call(ctx, "GET", "/api/v1/messages", {
    query: { anchor: input.before ?? "newest", include_anchor: !input.before, num_before: input.limit ?? 25, num_after: 0, apply_markdown: false, narrow: JSON.stringify(narrow) },
  });
  return { messages: data.messages.map((m: any) => ({ id: String(m.id), sender: m.sender_full_name, topic: m.subject, content: m.content, sentAt: m.timestamp })) };
}
