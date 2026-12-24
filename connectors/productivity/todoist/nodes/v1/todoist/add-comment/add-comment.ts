// todoist/add-comment@1: Comments on a task or a project.
// Todoist takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { taskId?: string; projectId?: string; text: string };
type Output = { status: "created" | "maybe_created"; commentId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (!input.taskId === !input.projectId) throw fail("invalid_input", "give taskId or projectId, one of them");
  const { data } = await call(ctx, "POST", "/api/v1/comments", { json: { task_id: input.taskId, project_id: input.projectId, content: input.text }, write: true });
  return { status: "created", commentId: data.id };
}
