// aws-iam/remove-from-group@1: Takes a user out of a group, and with it the group's permissions.
import { type Ctx, action } from "../lib/client.ts";

type Input = { userName: string; groupName: string };
type Output = { status: "removed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await action(ctx, "RemoveUserFromGroup", { UserName: input.userName, GroupName: input.groupName }, true);
  return { status: "removed" };
}
