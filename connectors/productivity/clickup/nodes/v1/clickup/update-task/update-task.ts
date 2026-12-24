// clickup/update-task@1: Changes a task's name, description, status, priority or due date. Repeating it writes the
// same values again.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  taskId: string;
  name?: string;
  description?: string;
  status?: string;
  priority?: number;
  dueDate?: number;
};
type Output = { id: string; url: string; taskStatus: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { taskId, dueDate, ...rest } = input;
  const { data } = await call(ctx, "PUT", `/task/${encodeURIComponent(taskId)}`, { json: { ...rest, due_date: dueDate } });
  return { id: data.id, url: data.url, taskStatus: data.status?.status ?? "" };
}
