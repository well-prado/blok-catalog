// line/reply-message@1: Answers a webhook's event, free of charge, within about a minute of it.
// LINE takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx, messagesOf } from "../lib/client.ts";

type Input = { replyToken: string; text?: string; messages?: Record<string, unknown>[]; silent?: boolean };
type Output = { status: "sent" | "maybe_sent"; messageIds?: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/v2/bot/message/reply", {
    json: { replyToken: input.replyToken, messages: messagesOf(input), notificationDisabled: input.silent }, write: true,
  });
  return { status: "sent", messageIds: (data?.sentMessages ?? []).map((m: any) => String(m.id)) };
}
