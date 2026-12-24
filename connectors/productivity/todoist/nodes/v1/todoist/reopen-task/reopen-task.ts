// todoist/reopen-task@1: Marks a completed task as not done.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string };
type Output = { status: "open" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", `/api/v1/tasks/${encodeURIComponent(input.taskId)}/reopen`);
  return { status: "open" };
}
