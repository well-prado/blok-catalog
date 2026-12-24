// discord/add-reaction@1: Reacts to a message. Repeating it leaves one reaction.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channelId: string; messageId: string; emoji: string };
type Output = { added: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "PUT", `/channels/${input.channelId}/messages/${input.messageId}/reactions/${encodeURIComponent(input.emoji)}/@me`);
  return { added: true };
}
