// aws-iam/create-user@1: Creates a user, with no password, key or permission. A name that is taken is a conflict,
// so a repeat never makes two.
import { type Ctx, action, userOf } from "../lib/client.ts";

type Input = { userName: string; path?: string; tags?: Record<string, unknown> };
type Output = {
  user: { userName: string; userId: string; arn: string; path: string; createdAt: string; passwordLastUsedAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const tags = Object.entries(input.tags ?? {}).flatMap(([key, value], at) => [[`Tags.member.${at + 1}.Key`, key], [`Tags.member.${at + 1}.Value`, String(value)]]);
  return { user: userOf(await action(ctx, "CreateUser", { UserName: input.userName, Path: input.path, ...Object.fromEntries(tags) }, true)) };
}
