// todoist/list-tasks@1: Lists active tasks, a page at a time, of a project, a section or a label.
import { call, type Ctx } from "../lib/client.ts";

type Input = { projectId?: string; sectionId?: string; label?: string; limit?: number; cursor?: string };
type Output = {
  tasks: { id: string; content: string; description: string; projectId: string; labels: string[]; priority: number; dueDate: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v1/tasks", {
    query: { project_id: input.projectId, section_id: input.sectionId, label: input.label, limit: input.limit ?? 50, cursor: input.cursor },
  });
  const tasks = data.results.map((t: any) => ({
    id: t.id, content: t.content, description: t.description ?? "", projectId: t.project_id,
    labels: t.labels ?? [], priority: t.priority, dueDate: t.due?.date ?? null,
  }));
  return { tasks, cursor: data.next_cursor ?? null };
}
