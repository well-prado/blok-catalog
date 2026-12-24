// line/push-message@1: Sends up to 5 messages to a user, a group or a room. A repeated step sends once.
import { call, type Ctx, retryKey, messagesOf } from "../lib/client.ts";

type Input = { to: string; text?: string; messages?: Record<string, unknown>[]; silent?: boolean };
type Output = { status: "sent"; messageIds: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/bot/message/push", {
    json: { to: input.to, messages: messagesOf(input), notificationDisabled: input.silent }, headers: retryKey(ctx),
  });
  return { status: "sent", messageIds: (data?.sentMessages ?? []).map((m: any) => String(m.id)) };
}
