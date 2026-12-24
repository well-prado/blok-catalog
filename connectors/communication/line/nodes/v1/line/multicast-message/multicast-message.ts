// line/multicast-message@1: Sends up to 5 messages to up to 500 users at once. A repeated step sends once.
import { call, type Ctx, retryKey, messagesOf } from "../lib/client.ts";

type Input = { to: string[]; text?: string; messages?: Record<string, unknown>[]; silent?: boolean };
type Output = { status: "sent" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/v2/bot/message/multicast", {
    json: { to: input.to, messages: messagesOf(input), notificationDisabled: input.silent }, headers: retryKey(ctx),
  });
  return { status: "sent" };
}
