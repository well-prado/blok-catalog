// aws-iam/delete-user@1: Deletes a user. AWS refuses one that still has keys, a password, groups or policies: that
// is a conflict.
import { type Ctx, action } from "../lib/client.ts";

type Input = { userName: string };
type Output = { status: "deleted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await action(ctx, "DeleteUser", { UserName: input.userName }, true);
  return { status: "deleted" };
}
