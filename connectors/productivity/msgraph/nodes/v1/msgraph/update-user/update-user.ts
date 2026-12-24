// msgraph/update-user@1: Blocks or lets in somebody's sign-in, or changes their data.
import { graph, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { user: string; enabled?: boolean; name?: string; jobTitle?: string; department?: string };
type Output = { updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await graph(ctx, "PATCH", `/v1.0/users/${encodeURIComponent(input.user)}`, {
    body: { accountEnabled: input.enabled, displayName: input.name, jobTitle: input.jobTitle, department: input.department },
  });
  return { updated: true };
}
