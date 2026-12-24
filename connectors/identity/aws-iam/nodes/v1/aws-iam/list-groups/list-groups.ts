// aws-iam/list-groups@1: Lists the account's groups.
import { type Ctx, action, tag, blocks, groupOf } from "../lib/client.ts";

type Input = { limit?: number; marker?: string };
type Output = {
  groups: { groupName: string; groupId: string; arn: string; createdAt: string }[];
  nextMarker: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const xml = await action(ctx, "ListGroups", { MaxItems: input.limit ?? 100, Marker: input.marker });
  return { groups: blocks(xml, "Groups").map(groupOf), nextMarker: tag(xml, "Marker") || null };
}
