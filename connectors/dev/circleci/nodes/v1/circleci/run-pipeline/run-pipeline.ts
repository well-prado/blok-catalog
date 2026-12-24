// circleci/run-pipeline@1: Starts a project's pipeline on a branch or a tag.
// CircleCI takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { project: string; branch?: string; tag?: string; parameters?: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: string; number?: number; state?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (input.branch && input.tag) throw fail("invalid_input", "give either branch or tag");
  const { data } = await call(ctx, "POST", `/project/${input.project.split("/").map(encodeURIComponent).join("/")}/pipeline`, {
    json: { branch: input.branch, tag: input.tag, parameters: input.parameters }, write: true,
  });
  return { status: "created", id: data.id, number: data.number, state: data.state };
}
