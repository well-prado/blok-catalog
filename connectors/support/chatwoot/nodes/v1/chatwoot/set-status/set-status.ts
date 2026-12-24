// chatwoot/set-status@1: Opens, resolves, snoozes or sets aside a conversation.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { conversationId: number; status: "open" | "resolved" | "pending" | "snoozed"; snoozedUntil?: string };
type Output = { status: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const until = input.snoozedUntil ? Math.floor(Date.parse(input.snoozedUntil) / 1000) : undefined;
  if (Number.isNaN(until)) throw fail("invalid_input", "snoozedUntil is not an ISO time");
  const { data } = await call(ctx, "POST", `/conversations/${input.conversationId}/toggle_status`, { json: { status: input.status, snoozed_until: until } });
  return { status: data.payload.current_status };
}
