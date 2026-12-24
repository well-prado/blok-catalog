// gitlab/add-comment@1: Comments on an issue or a merge request.
// GitLab takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { project: string; on?: "issues" | "merge_requests"; iid: number; body: string };
type Output = { status: "created" | "maybe_created"; id?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const path = `/api/v4/projects/${encodeURIComponent(input.project)}/${input.on ?? "issues"}/${input.iid}/notes`;
  const { data } = await call(ctx, "POST", path, { json: { body: input.body }, write: true });
  return { status: "created", id: data.id };
}
