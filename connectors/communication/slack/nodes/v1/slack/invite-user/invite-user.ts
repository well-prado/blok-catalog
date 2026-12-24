// slack/invite-user@1: Adds a person to a channel. Someone already in it stays, with no error.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channel: string; userId: string };
type Output = { invited: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "POST", "/conversations.invite", { json: { channel: input.channel, users: input.userId } });
    return { invited: true };
  } catch (e: any) {
    if (e?.message === "already_in_channel") return { invited: false };
    throw e;
  }
}
