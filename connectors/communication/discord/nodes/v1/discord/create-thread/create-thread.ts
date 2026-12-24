// discord/create-thread@1: Opens a thread, from a message or on its own in the channel.
// Discord takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channelId: string; name: string; messageId?: string };
type Output = { status: "created" | "maybe_created"; threadId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const path = input.messageId === undefined ? `/channels/${input.channelId}/threads` : `/channels/${input.channelId}/messages/${input.messageId}/threads`;
  const { data } = await call(ctx, "POST", path, { json: { name: input.name, type: input.messageId === undefined ? 11 : undefined }, write: true });
  return { status: "created", threadId: data.id };
}
