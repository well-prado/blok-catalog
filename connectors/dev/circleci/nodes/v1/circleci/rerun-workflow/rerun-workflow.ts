// circleci/rerun-workflow@1: Runs a workflow again, whole or from the jobs that failed.
// CircleCI takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string; onlyFailed?: boolean };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/workflow/${encodeURIComponent(input.id)}/rerun`, { json: { from_failed: input.onlyFailed ?? false }, write: true });
  return { status: "created", id: data.workflow_id };
}
