// google-tasks/complete-task@1: Marks a task as done.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string; listId?: string };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/tasks/v1/lists/${encodeURIComponent(input.listId ?? "@default")}/tasks/${encodeURIComponent(input.taskId)}`;
  const { data } = await call(ctx, "PATCH", path, { json: { status: "completed" } });
  return { id: data.id };
}
