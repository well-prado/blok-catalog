// aws-iam/add-to-group@1: Puts a user in a group, which gives it the group's permissions. One already in it stays
// in it.
import { type Ctx, action } from "../lib/client.ts";

type Input = { userName: string; groupName: string };
type Output = { status: "added" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await action(ctx, "AddUserToGroup", { UserName: input.userName, GroupName: input.groupName }, true);
  return { status: "added" };
}
