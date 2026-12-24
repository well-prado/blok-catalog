// todoist/delete-task@1: Deletes a task and the ones under it.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "DELETE", `/api/v1/tasks/${encodeURIComponent(input.taskId)}`);
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
