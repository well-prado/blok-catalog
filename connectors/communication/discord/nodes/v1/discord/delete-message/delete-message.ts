// discord/delete-message@1: Deletes a message.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channelId: string; messageId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "DELETE", `/channels/${input.channelId}/messages/${input.messageId}`);
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found" && !/channel/i.test(e.message)) return { deleted: false };
    throw e;
  }
}
