// aws-iam/get-user@1: Reads a user and the groups it is in.
import { type Ctx, action, blocks, userOf, groupOf } from "../lib/client.ts";

type Input = { userName: string };
type Output = {
  user: { userName: string; userId: string; arn: string; path: string; createdAt: string; passwordLastUsedAt: string | null };
  groups: string[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const found = await action(ctx, "GetUser", { UserName: input.userName });
  const groups = await action(ctx, "ListGroupsForUser", { UserName: input.userName, MaxItems: 1000 }); // a user is in 10 groups at most
  return { user: userOf(found), groups: blocks(groups, "Groups").map((x) => groupOf(x).groupName) };
}
