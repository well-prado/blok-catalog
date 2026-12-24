// sentry/update-issue@1: Resolves an issue, opens it again, archives it, or gives it to somebody.
import { call, fail, type Ctx, issues } from "../lib/client.ts";

type Input = {
  issueId: string;
  status?: "resolved" | "resolvedInNextRelease" | "unresolved" | "ignored";
  assignedTo?: string;
};
type Output = { issueStatus: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.status === undefined && input.assignedTo === undefined) throw fail("invalid_input", "nothing to change was given");
  const { data } = await call(ctx, "PUT", `${issues(ctx)}/${encodeURIComponent(input.issueId)}/`, { json: { status: input.status, assignedTo: input.assignedTo } });
  return { issueStatus: data.status };
}
