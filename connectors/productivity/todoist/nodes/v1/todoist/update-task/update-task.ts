// todoist/update-task@1: Changes a task. Only what is given changes.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  taskId: string;
  content?: string;
  description?: string;
  labels?: string[];
  priority?: number;
  due?: string;
  assigneeId?: string;
};
type Output = {
  id: string;
  content: string;
  description: string;
  projectId: string;
  sectionId: string | null;
  labels: string[];
  priority: number;
  dueDate: string | null;
  assigneeId: string | null;
  done: boolean;
  url: string;
};

const taskOf = (t: any) => ({
  id: t.id, content: t.content, description: t.description ?? "", projectId: t.project_id, sectionId: t.section_id ?? null, labels: t.labels ?? [], priority: t.priority,
  dueDate: t.due?.date ?? null, assigneeId: t.responsible_uid ?? null, done: Boolean(t.checked), url: `https://app.todoist.com/app/task/${t.id}`,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const changes = { content: input.content, description: input.description, labels: input.labels, priority: input.priority, due_string: input.due, assignee_id: input.assigneeId };
  if (Object.values(changes).every((x) => x === undefined)) throw fail("invalid_input", "nothing to change was given");
  const { data } = await call(ctx, "POST", `/api/v1/tasks/${encodeURIComponent(input.taskId)}`, { json: changes });
  return taskOf(data);
}
