// todoist/move-task@1: Moves a task to another project, section, or under another task.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { taskId: string; projectId?: string; sectionId?: string; parentId?: string };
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
  const to = { project_id: input.projectId, section_id: input.sectionId, parent_id: input.parentId };
  if (Object.values(to).filter((x) => x !== undefined).length !== 1) throw fail("invalid_input", "give projectId, sectionId or parentId, one of them");
  const { data } = await call(ctx, "POST", `/api/v1/tasks/${encodeURIComponent(input.taskId)}/move`, { json: to });
  return taskOf(data);
}
