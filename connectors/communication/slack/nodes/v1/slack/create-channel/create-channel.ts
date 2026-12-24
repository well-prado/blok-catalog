// slack/create-channel@1: Creates a channel. A name already taken is conflict.
// Slack takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name: string; isPrivate?: boolean };
type Output = { status: "created" | "maybe_created"; channelId?: string; name?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/conversations.create", { json: { name: input.name, is_private: input.isPrivate }, write: true });
  return { status: "created", channelId: data.channel.id, name: data.channel.name };
}
