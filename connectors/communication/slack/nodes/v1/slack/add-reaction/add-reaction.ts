// slack/add-reaction@1: Adds an emoji reaction to a message. Repeating it leaves one reaction.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channel: string; ts: string; emoji: string };
type Output = { added: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "POST", "/reactions.add", { json: { channel: input.channel, timestamp: input.ts, name: input.emoji.replaceAll(":", "") } });
    return { added: true };
  } catch (e: any) {
    if (e?.message === "already_reacted") return { added: false };
    throw e;
  }
}
