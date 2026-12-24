// slack/delete-message@1: Deletes a message the bot posted.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channel: string; ts: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "POST", "/chat.delete", { json: { channel: input.channel, ts: input.ts } });
    return { deleted: true };
  } catch (e: any) {
    if (e?.message === "message_not_found") return { deleted: false };
    throw e;
  }
}
