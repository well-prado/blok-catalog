// todoist/get-task@1: Reads a task.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taskId: string };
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
  const { data } = await call(ctx, "GET", `/api/v1/tasks/${encodeURIComponent(input.taskId)}`);
  return taskOf(data);
}
