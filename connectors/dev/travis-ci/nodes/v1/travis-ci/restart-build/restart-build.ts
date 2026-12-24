// travis-ci/restart-build@1: Runs a build that has ended again.
// Travis CI takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string };
type Output = { status: "created" | "maybe_created" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  await call(ctx, "POST", `/build/${encodeURIComponent(input.id)}/restart`, { write: true });
  return { status: "created" };
}
