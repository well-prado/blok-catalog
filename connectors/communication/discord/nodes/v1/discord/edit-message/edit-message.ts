// discord/edit-message@1: Changes a message the bot posted. Repeating it leaves the message as it is.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { channelId: string; messageId: string; content?: string; embeds?: Record<string, unknown>[] };
type Output = { messageId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.content === undefined && input.embeds === undefined) throw fail("invalid_input", "give content, embeds or both");
  await call(ctx, "PATCH", `/channels/${input.channelId}/messages/${input.messageId}`, { json: { content: input.content, embeds: input.embeds } });
  return { messageId: input.messageId };
}
