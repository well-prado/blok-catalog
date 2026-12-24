// aws-iam/list-users@1: Lists the account's users.
import { type Ctx, action, tag, blocks, userOf } from "../lib/client.ts";

type Input = { pathPrefix?: string; limit?: number; marker?: string };
type Output = {
  users: { userName: string; userId: string; arn: string; path: string; createdAt: string; passwordLastUsedAt: string | null }[];
  nextMarker: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const xml = await action(ctx, "ListUsers", { PathPrefix: input.pathPrefix, MaxItems: input.limit ?? 100, Marker: input.marker });
  return { users: blocks(xml, "Users").map(userOf), nextMarker: tag(xml, "Marker") || null };
}
