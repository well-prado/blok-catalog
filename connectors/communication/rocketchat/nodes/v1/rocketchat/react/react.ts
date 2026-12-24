// rocketchat/react@1: Adds a reaction to a message; repeating it changes nothing.
import { call, type Ctx } from "../lib/client.ts";

type Input = { messageId: string; emoji: string };
type Output = { reacted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/api/v1/chat.react", { json: { messageId: input.messageId, emoji: input.emoji, shouldReact: true } });
  return { reacted: true };
}
