// vero/delete-user@1: Deletes a user with their properties and history, for good.
import { call, type Ctx } from "../lib/client.ts";

type Input = { userId: string };
type Output = { status: "deleted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/users/delete", { json: { id: input.userId } });
  return { status: "deleted" };
}
