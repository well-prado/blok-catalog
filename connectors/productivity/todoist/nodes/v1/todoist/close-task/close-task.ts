// todoist/close-task@1: Completes a task.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/api/v1/tasks/${encodeURIComponent(input.taskId)}/close`);
  return { id: input.taskId };
}
