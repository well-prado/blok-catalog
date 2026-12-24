// travis-ci/start-build@1: Asks for a build of a repository's branch.
// Travis CI takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { repo: string; branch?: string; message?: string; config?: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; requestId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/repo/${encodeURIComponent(input.repo)}/requests`, {
    json: { request: { branch: input.branch, message: input.message, config: input.config } }, write: true,
  });
  return { status: "created", requestId: String(data.request.id) };
}
