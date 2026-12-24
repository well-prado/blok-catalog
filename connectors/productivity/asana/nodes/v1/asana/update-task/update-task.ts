// asana/update-task@1: Changes a task, or completes it. Repeating it writes the same values again.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  taskId: string;
  name?: string;
  notes?: string;
  assignee?: string;
  dueOn?: string;
  completed?: boolean;
  customFields?: Record<string, unknown>;
};
type Output = { id: string; completed: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/tasks/${encodeURIComponent(input.taskId)}`, {
    json: {
      data: {
        name: input.name, notes: input.notes, assignee: input.assignee, due_on: input.dueOn,
        completed: input.completed, custom_fields: input.customFields,
      },
    },
  });
  return { id: data.data.gid, completed: data.data.completed === true };
}
