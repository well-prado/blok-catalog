// waha/mark-seen@1: Marks a chat's messages as read.
import { call, type Ctx } from "../lib/client.ts";

type Input = { session?: string; chatId: string };
type Output = { status: "seen" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/api/sendSeen", { json: { session: input.session ?? "default", chatId: input.chatId } });
  return { status: "seen" };
}
