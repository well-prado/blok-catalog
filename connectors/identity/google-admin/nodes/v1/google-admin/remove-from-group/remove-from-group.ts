// google-admin/remove-from-group@1: Takes somebody out of a group.
import { call, type Ctx } from "../lib/client.ts";

type Input = { group: string; member: string };
type Output = { removed: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/admin/directory/v1/groups/${encodeURIComponent(input.group)}/members/${encodeURIComponent(input.member)}`);
  return { removed: true };
}
