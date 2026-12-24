// todoist/create-task@1: Creates a task; dueString takes a date in words ("tomorrow at 12:00").
// Todoist takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  content: string;
  description?: string;
  projectId?: string;
  sectionId?: string;
  parentId?: string;
  labels?: string[];
  priority?: number;
  dueString?: string;
  dueLang?: string;
  dueDate?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v1/tasks", {
    json: {
      content: input.content, description: input.description, project_id: input.projectId, section_id: input.sectionId, parent_id: input.parentId,
      labels: input.labels, priority: input.priority, due_string: input.dueString, due_lang: input.dueLang, due_date: input.dueDate,
    },
    write: true,
  });
  return { status: "created", id: data.id };
}
