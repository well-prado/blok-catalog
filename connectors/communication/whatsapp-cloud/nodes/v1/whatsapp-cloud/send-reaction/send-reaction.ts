// whatsapp-cloud/send-reaction@1: Reacts to a message with an emoji. An empty one takes the reaction off.
import { type Ctx, message } from "../lib/client.ts";

type Input = { to: string; messageId: string; emoji: string };
type Output = { messageId: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { messageId } = await message(ctx, input.to, "reaction", { message_id: input.messageId, emoji: input.emoji });
  return { messageId: messageId ?? null };
}
