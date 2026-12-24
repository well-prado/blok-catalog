// vero/resubscribe-user@1: Lets a user who had unsubscribed get messages again. Only with their consent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { userId: string };
type Output = { status: "subscribed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/users/resubscribe", { json: { id: input.userId } });
  return { status: "subscribed" };
}
