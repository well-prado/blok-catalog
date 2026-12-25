// gitea/run-workflow@1: Starts a Gitea Actions workflow that has the workflow_dispatch trigger.
// Gitea takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx, at } from "../lib/client.ts";

type Input = { repo: string; workflow: string; ref: string; inputs?: Record<string, string> };
type Output = { status: "started" | "maybe_started" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  await call(ctx, "POST", at(input.repo, `/actions/workflows/${encodeURIComponent(input.workflow)}/dispatches`), { json: { ref: input.ref, inputs: input.inputs }, write: true });
  return { status: "started" };
}
