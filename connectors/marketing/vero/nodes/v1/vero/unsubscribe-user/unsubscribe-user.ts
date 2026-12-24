// vero/unsubscribe-user@1: Stops every message to a user.
import { call, type Ctx } from "../lib/client.ts";

type Input = { userId: string };
type Output = { status: "unsubscribed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/users/unsubscribe", { json: { id: input.userId } });
  return { status: "unsubscribed" };
}
