// gitlab/run-pipeline@1: Starts a pipeline on a branch or tag, with variables.
// GitLab takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { project: string; ref: string; variables?: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const variables = Object.entries(input.variables ?? {}).map(([key, value]) => ({ key, value: String(value) }));
  const { data } = await call(ctx, "POST", `/api/v4/projects/${encodeURIComponent(input.project)}/pipeline`, {
    json: { ref: input.ref, variables: variables.length ? variables : undefined },
    write: true,
  });
  return { status: "created", id: data.id, url: data.web_url };
}
