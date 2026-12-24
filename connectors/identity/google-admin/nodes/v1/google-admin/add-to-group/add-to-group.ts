// google-admin/add-to-group@1: Puts somebody in a group; who is already there is a conflict.
import { call, type Ctx } from "../lib/client.ts";

type Input = { group: string; email: string; role?: "MEMBER" | "MANAGER" | "OWNER" };
type Output = { memberId: string; role: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/admin/directory/v1/groups/${encodeURIComponent(input.group)}/members`, { json: { email: input.email, role: input.role ?? "MEMBER" } });
  return { memberId: data.id, role: data.role };
}
